import { gameAbi, gameRpc, checkGameDeployment, safeNumber } from "./gameChain";
import { REGISTRY } from "./chainConfig";
import { createPublicClient, http } from "viem";
import { monad } from "viem/chains";
import { createContractPointCache } from "./contractPointCache";
import { logger } from "./logger";

export type ContractPointBalance = {
  points: number;
  status: "available" | "not_registered";
};

export type PointPeriod = "alltime" | "weekly";

export type PointProjection = {
  appPoints: number;
  contractPoints: number | null;
  contractPointsStatus: "available" | "not_registered" | "not_included";
  totalPoints: number;
};

type ReadUserPoints = (wallet: string) => Promise<{ registered: boolean; points: bigint }>;
type ReadUserBatch = (wallets: string[]) => Promise<{ registered: boolean; points: bigint }[]>;

export class ContractPointsUnavailableError extends Error {
  constructor() {
    super("Live contract points are unavailable");
    this.name = "ContractPointsUnavailableError";
  }
}

// Isolate read-only ranking traffic from payment/recovery RPC behavior.
// Multicall combines 16 users into one eth_call rather than 16 rate-limited
// RPC requests. Do not also JSON-RPC batch: the public gateway rate-limits it.
const pointsRpc = createPublicClient({ transport: http(gameRpc.transport.url, {
  retryCount: 1, retryDelay: 500, timeout: 3_000,
}) });

function normalizeWallet(wallet: string) {
  const normalized = wallet.toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(normalized)) throw new Error("Invalid wallet address in leaderboard data");
  return normalized;
}

export async function readContractPointBalances(
  wallets: string[],
  readUser: ReadUserPoints,
): Promise<Map<string, ContractPointBalance>> {
  const unique = [...new Set(wallets.map(normalizeWallet))];
  const balances = new Map<string, ContractPointBalance>();
  for (let offset = 0; offset < unique.length; offset += 4) {
    const chunk = unique.slice(offset, offset + 4);
    const resolved = await Promise.allSettled(chunk.map(async (wallet) => {
      const user = await readUser(wallet);
      return [wallet, user.registered
        ? { points: safeNumber(user.points), status: "available" as const }
        : { points: 0, status: "not_registered" as const }] as const;
    }));
    // Drain the entire bounded batch before failing, so the next refresh never
    // overlaps abandoned requests from a rejected Promise.all.
    for (const result of resolved) {
      if (result.status === "fulfilled") balances.set(...result.value);
    }
    const failed = resolved.find(result => result.status === "rejected");
    if (failed?.status === "rejected") throw failed.reason;
  }
  return balances;
}

export async function readContractPointBatches(
  wallets: string[], readBatch: ReadUserBatch, save: (wallet: string, balance: ContractPointBalance) => void,
  deadline = Infinity,
) {
  for (let offset = 0; offset < wallets.length; offset += 16) {
    if (Date.now() >= deadline) throw new ContractPointsUnavailableError();
    const chunk = wallets.slice(offset, offset + 16);
    const users = await readBatch(chunk);
    if (users.length !== chunk.length) throw new Error("Incomplete contract point batch");
    users.forEach((user, index) => save(chunk[index], user.registered
      ? { points: safeNumber(user.points), status: "available" }
      : { points: 0, status: "not_registered" }));
  }
}

const cachedPoints = createContractPointCache<ContractPointBalance>({
  waitTimeoutMs: 10_000,
  timeoutError: () => new ContractPointsUnavailableError(),
  refresh: async (wallets, save) => {
    const deadline = Date.now() + 8_000;
    let stage = "deployment";
    try {
      await checkGameDeployment(pointsRpc);
      stage = "balances";
      await readContractPointBatches(wallets, async chunk => {
        const users = await pointsRpc.multicall({
          multicallAddress: monad.contracts.multicall3.address,
          allowFailure: false, batchSize: 0,
          contracts: chunk.map(wallet => ({ address: REGISTRY, abi: gameAbi,
            functionName: "users" as const, args: [wallet as `0x${string}`] as const })),
        });
        return users.map(user => ({ registered: user[0], points: user[5] }));
      }, save, deadline);
    } catch (error) {
      // Log only classification, never RPC calldata, addresses or full error
      // messages (which viem may populate with request payloads).
      const errors: { name: string; status?: number; code?: number }[] = [];
      let cause: unknown = error;
      for (let depth = 0; cause && depth < 5; depth++) {
        const value = cause as { status?: unknown; code?: unknown; cause?: unknown };
        errors.push({ name: cause instanceof Error ? cause.name : "UnknownError",
          status: typeof value.status === "number" ? value.status : undefined,
          code: typeof value.code === "number" ? value.code : undefined });
        cause = value.cause;
      }
      logger.warn({ stage, errors },
      "Contract point refresh failed");
      throw new ContractPointsUnavailableError();
    }
  },
});

export async function loadLeaderboardContractPoints(wallets: string[]) {
  return cachedPoints(wallets.map(normalizeWallet));
}

export function projectPoints(
  appPoints: number,
  period: PointPeriod,
  contractBalance?: ContractPointBalance,
): PointProjection {
  if (!Number.isSafeInteger(appPoints) || appPoints < 0) throw new Error("Invalid app point balance");
  if (period === "weekly") {
    return {
      appPoints,
      contractPoints: null,
      contractPointsStatus: "not_included",
      totalPoints: appPoints,
    };
  }
  if (!contractBalance) throw new Error("Contract points are unavailable");
  const totalPoints = appPoints + contractBalance.points;
  if (!Number.isSafeInteger(totalPoints)) throw new Error("Combined point balance is too large to rank safely");
  return {
    appPoints,
    contractPoints: contractBalance.points,
    contractPointsStatus: contractBalance.status,
    totalPoints,
  };
}
