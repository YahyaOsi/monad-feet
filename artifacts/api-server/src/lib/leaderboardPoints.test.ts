import test from "node:test";
import assert from "node:assert/strict";
import { projectPoints, readContractPointBalances, readContractPointBatches } from "./leaderboardPoints";

const walletA = `0x${"a".repeat(40)}`;
const walletB = `0x${"b".repeat(40)}`;

test("all-time totals add the app and registered contract balances once", () => {
  assert.deepEqual(projectPoints(125, "alltime", { points: 40, status: "available" }), {
    appPoints: 125,
    contractPoints: 40,
    contractPointsStatus: "available",
    totalPoints: 165,
  });
});

test("a successful read for an unregistered wallet is an explicit zero contract balance", async () => {
  const balances = await readContractPointBalances([walletA], async () => ({
    registered: false,
    points: 0n,
  }));
  assert.deepEqual(balances.get(walletA), { points: 0, status: "not_registered" });
  assert.equal(projectPoints(17, "alltime", balances.get(walletA)).totalPoints, 17);
});

test("weekly ranking remains app-only even when a lifetime contract balance exists", () => {
  assert.deepEqual(projectPoints(12, "weekly", { points: 900, status: "available" }), {
    appPoints: 12,
    contractPoints: null,
    contractPointsStatus: "not_included",
    totalPoints: 12,
  });
});

test("missing all-time contract data and failed RPC reads cannot become zero", async () => {
  assert.throws(() => projectPoints(12, "alltime"), /unavailable/i);
  await assert.rejects(
    readContractPointBalances([walletA], async () => { throw new Error("RPC failed"); }),
    /RPC failed/,
  );
});

test("wallet lookups are case-insensitive and duplicate addresses are read once", async () => {
  let reads = 0;
  const balances = await readContractPointBalances([walletA, walletA.toUpperCase().replace("0X", "0x")], async () => {
    reads += 1;
    return { registered: true, points: 0n };
  });
  assert.equal(reads, 1);
  assert.deepEqual(balances.get(walletA), { points: 0, status: "available" });
});

test("RPC fan-out stays bounded and failed batches drain before returning", async () => {
  let active = 0, maximum = 0, finished = 0;
  await assert.rejects(readContractPointBalances(
    Array.from({ length: 12 }, (_, i) => `0x${(i + 1).toString(16).padStart(40, "0")}`),
    async wallet => {
      active++; maximum = Math.max(maximum, active);
      try {
        await Promise.resolve();
        if (wallet.endsWith("1")) throw new Error("busy");
        await new Promise(resolve => setTimeout(resolve, 5));
        return { registered: true, points: 1n };
      } finally { active--; finished++; }
    },
  ), /busy/);
  assert.equal(maximum, 4);
  assert.equal(finished, 4);
  assert.equal(active, 0);
});

test("64 wallets require four aggregate reads, preserving zero and registered balances", async () => {
  const batches: number[] = [];
  const balances = new Map();
  await readContractPointBatches(Array.from({ length: 64 }, (_, i) => String(i)), async wallets => {
    batches.push(wallets.length);
    return wallets.map(wallet => ({ registered: wallet !== "0", points: BigInt(wallet) }));
  }, (wallet, balance) => balances.set(wallet, balance));
  assert.deepEqual(batches, [16, 16, 16, 16]);
  assert.equal(balances.size, 64);
  assert.deepEqual(balances.get("0"), { points: 0, status: "not_registered" });
  assert.deepEqual(balances.get("63"), { points: 63, status: "available" });
});

test("missing or failed aggregate results are never invented as zero", async () => {
  let saved = 0;
  await assert.rejects(readContractPointBatches(["a"], async () => [], () => saved++), /Incomplete/);
  await assert.rejects(readContractPointBatches(["a"], async () => { throw new Error("429"); }, () => saved++), /429/);
  assert.equal(saved, 0);
});

test("an exhausted refresh budget stops additional aggregate calls", async () => {
  let calls = 0;
  await assert.rejects(readContractPointBatches(["a"], async () => {
    calls++;
    return [{ registered: true, points: 1n }];
  }, () => {}, Date.now() - 1), /unavailable/i);
  assert.equal(calls, 0);
});

