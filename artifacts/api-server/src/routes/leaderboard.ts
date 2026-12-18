import { Router, type IRouter, type Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import {
  ContractPointsUnavailableError,
  loadLeaderboardContractPoints,
  projectPoints,
  type ContractPointBalance,
  type PointPeriod,
} from "../lib/leaderboardPoints";

type SortBy = "points" | "subscribers" | "engagement" | "likes";
type Period = PointPeriod;
type LeaderRow = {
  rank: number;
  userId: number;
  name: string | null;
  username: string | null;
  avatarUrl: string | null;
  registrationTxHash: string | null;
  appPoints: number;
  contractPoints: number | null;
  contractPointsStatus: "available" | "not_registered" | "not_included";
  totalPoints: number;
  currentStreak: number;
  longestStreak: number;
  postCount: number;
  likeCount: number;
  subscriberCount: number;
  subscriptionCount: number;
  engagementScore: number;
};

type PointReader = typeof loadLeaderboardContractPoints;
const VALID_SORT: Set<string> = new Set(["points", "subscribers", "engagement", "likes"]);
const VALID_PERIOD: Set<string> = new Set(["alltime", "weekly"]);
const allTimePoints = sql`COALESCE(st.total_points, 0)::float`;
const weeklyPoints = sql`COALESCE((
  SELECT SUM(pa.points) FROM point_awards pa
  WHERE pa.user_id = u.id AND pa.awarded_at >= NOW() - INTERVAL '7 days'
), 0)::float`;

function numberValue(value: unknown) {
  const number = typeof value === "number" ? value : Number(value ?? 0);
  if (!Number.isSafeInteger(number) || number < 0) throw new Error("Invalid leaderboard statistic");
  return number;
}

function compareDescending(a: number, b: number) {
  return a === b ? 0 : a > b ? -1 : 1;
}

function compareEntries(a: LeaderRow, b: LeaderRow, sortBy: SortBy) {
  if (sortBy === "subscribers") {
    return compareDescending(a.subscriberCount, b.subscriberCount)
      || compareDescending(a.totalPoints, b.totalPoints)
      || a.userId - b.userId;
  }
  if (sortBy === "engagement") {
    return compareDescending(a.engagementScore, b.engagementScore)
      || compareDescending(a.totalPoints, b.totalPoints)
      || a.userId - b.userId;
  }
  if (sortBy === "likes") {
    return compareDescending(a.likeCount, b.likeCount)
      || compareDescending(a.totalPoints, b.totalPoints)
      || a.userId - b.userId;
  }
  return compareDescending(a.totalPoints, b.totalPoints)
    || compareDescending(a.engagementScore, b.engagementScore)
    || a.userId - b.userId;
}

async function loadLeaderboardEntries(period: Period, sortBy: SortBy, readPoints: PointReader): Promise<LeaderRow[]> {
  const periodFilter = period === "weekly" ? sql`AND p.created_at > NOW() - INTERVAL '7 days'` : sql``;
  const likePeriodFilter = period === "weekly" ? sql`AND pl.created_at > NOW() - INTERVAL '7 days'` : sql``;
  const pointsExpr = period === "weekly" ? weeklyPoints : allTimePoints;

  const result = await db.execute(sql`
    SELECT
      u.id                                                    AS "userId",
      u.wallet_address                                        AS "walletAddress",
      u.name,
      u.username,
      u.avatar_url                                            AS "avatarUrl",
      u.registration_tx_hash                                  AS "registrationTxHash",
      ${pointsExpr}                                           AS "appPoints",
      COALESCE(st.current_streak, 0)::int                     AS "currentStreak",
      COALESCE(st.longest_streak, 0)::int                     AS "longestStreak",
      COUNT(DISTINCT p.id)::int                               AS "postCount",
      COUNT(DISTINCT pl.id)::int                              AS "likeCount",
      (
        SELECT COUNT(*)::int
        FROM subscriptions s
        WHERE s.creator_id = u.id
          AND s.expires_at > NOW()
      )                                                       AS "subscriberCount",
      (
        SELECT COUNT(*)::int FROM subscriptions s
        WHERE s.subscriber_id = u.id AND s.expires_at > NOW()
      )                                                       AS "subscriptionCount",
      (COUNT(DISTINCT pl.id) + COUNT(DISTINCT p.id) * 2)::int AS "engagementScore"
    FROM users u
    LEFT JOIN streaks st ON st.user_id = u.id
    LEFT JOIN posts p    ON p.author_id = u.id ${periodFilter}
    LEFT JOIN post_likes pl ON pl.post_id = p.id ${likePeriodFilter}
    GROUP BY
      u.id, u.wallet_address, u.name, u.username, u.avatar_url, u.registration_tx_hash,
      st.total_points, st.current_streak, st.longest_streak
  `);

  const raw = result as unknown as { rows?: Record<string, unknown>[] };
  const rows: Record<string, unknown>[] = Array.isArray(result)
    ? (result as unknown as Record<string, unknown>[])
    : (raw.rows ?? []);
  // Missing historical registration proof does not prove an on-chain balance is zero.
  const balancesByWallet = period === "alltime" && rows.length
    ? await readPoints(rows.map(row => String(row.walletAddress)))
    : new Map<string, ContractPointBalance>();

  const entries = rows.map((row) => {
    const wallet = String(row.walletAddress).toLowerCase();
    const registrationTxHash = (row.registrationTxHash as string | null) ?? null;
    const contractBalance = period === "weekly"
      ? undefined
      : balancesByWallet.get(wallet);
    if (period === "alltime" && !contractBalance) {
      throw new ContractPointsUnavailableError();
    }
    const points = projectPoints(numberValue(row.appPoints), period, contractBalance);
    return {
      rank: 0,
      userId: numberValue(row.userId),
      name: (row.name as string | null) ?? null,
      username: (row.username as string | null) ?? null,
      avatarUrl: (row.avatarUrl as string | null) ?? null,
      registrationTxHash,
      ...points,
      currentStreak: numberValue(row.currentStreak),
      longestStreak: numberValue(row.longestStreak),
      postCount: numberValue(row.postCount),
      likeCount: numberValue(row.likeCount),
      subscriberCount: numberValue(row.subscriberCount),
      subscriptionCount: numberValue(row.subscriptionCount),
      engagementScore: numberValue(row.engagementScore),
    };
  });
  entries.sort((a, b) => compareEntries(a, b, sortBy));
  entries.forEach((entry, index) => { entry.rank = index + 1; });
  return entries;
}

function readPeriod(value: unknown): Period {
  return typeof value === "string" && VALID_PERIOD.has(value) ? value as Period : "alltime";
}

function readSortBy(value: unknown): SortBy {
  return typeof value === "string" && VALID_SORT.has(value) ? value as SortBy : "points";
}

function unavailable(res: Response) {
  res.status(503).json({ error: "Live contract points are unavailable. Please retry." });
}

export function createLeaderboardRouter(readPoints: PointReader = loadLeaderboardContractPoints): IRouter {
const router: IRouter = Router();
router.get("/leaderboard", async (req, res): Promise<void> => {
  try {
    const entries = await loadLeaderboardEntries(readPeriod(req.query.period), readSortBy(req.query.sortBy), readPoints);
    res.json(entries.slice(0, 50));
  } catch (error) {
    if (!(error instanceof ContractPointsUnavailableError)) throw error;
    req.log?.warn("Leaderboard point sources could not be combined");
    unavailable(res);
  }
});

router.get("/leaderboard/me", async (req, res): Promise<void> => {
  const walletAddress = req.headers["x-wallet-address"];
  const wallet = Array.isArray(walletAddress) ? walletAddress[0] : walletAddress;
  if (!wallet) { res.status(401).json({ error: "Unauthorized" }); return; }

  const currentUserResult = await db.execute(sql`
    SELECT id FROM users WHERE lower(wallet_address) = ${wallet.toLowerCase()} LIMIT 1
  `);
  const rawUser = currentUserResult as unknown as { rows?: Record<string, unknown>[] };
  const userRows: Record<string, unknown>[] = Array.isArray(currentUserResult)
    ? (currentUserResult as unknown as Record<string, unknown>[])
    : (rawUser.rows ?? []);
  if (!userRows.length) { res.status(404).json({ error: "User not found" }); return; }
  const userId = numberValue(userRows[0].id);

  try {
    const entries = await loadLeaderboardEntries(readPeriod(req.query.period), "points", readPoints);
    const row = entries.find(entry => entry.userId === userId);
    if (!row) { res.status(404).json({ error: "No rank data" }); return; }
    res.json({
      userId,
      rank: row.rank,
      totalUsers: entries.length,
      totalPoints: row.totalPoints,
      appPoints: row.appPoints,
      contractPoints: row.contractPoints,
      contractPointsStatus: row.contractPointsStatus,
      currentStreak: row.currentStreak,
      subscriberCount: row.subscriberCount,
      name: row.name,
      username: row.username,
      avatarUrl: row.avatarUrl,
    });
  } catch (error) {
    if (!(error instanceof ContractPointsUnavailableError)) throw error;
    req.log?.warn("Personal leaderboard point sources could not be combined");
    unavailable(res);
  }
});

return router;
}

export default createLeaderboardRouter();
