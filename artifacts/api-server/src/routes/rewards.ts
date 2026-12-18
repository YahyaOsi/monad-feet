import { Router, type IRouter } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db, usersTable, streaksTable, rewardClaimsTable } from "@workspace/db";
import { claimable, xTaskReward, utcDay } from "../reward-rules";
import { recordPointAward } from "../lib/pointAwards";
import { getActiveTeamBoost, calculateAccountWideBoost, recordTeamBoostRewardEvent } from "../lib/teamBoosts";

const router: IRouter = Router();
const lifetimeTasks = ["follow", "like", "comment", "notifications"] as const;
const postTask = "post_x";

async function currentUser(wallet: string) {
  const [user] = await db.select({ id: usersTable.id }).from(usersTable)
    .where(eq(usersTable.walletAddress, wallet));
  return user;
}

router.get("/rewards/x", async (req, res): Promise<void> => {
  const user = await currentUser(req.headers["x-wallet-address"] as string);
  if (!user) { res.status(404).json({ error: "User not found" }); return; }
  const today = utcDay(new Date());
  const claims = await db.select().from(rewardClaimsTable).where(eq(rewardClaimsTable.userId, user.id));
  res.json({
    utcDay: today,
    lifetime: Object.fromEntries(lifetimeTasks.map(task => [task, claims.some(c => c.task === task)])),
    postClaimedToday: claims.some(c => c.task === postTask && c.dayKey === today),
    // Retain the response field for older clients; X tasks no longer grant invites.
    postStreakEligible: false,
  });
});

router.post("/rewards/x/:task", async (req, res): Promise<void> => {
  const task = req.params.task;
  if (task !== postTask && !lifetimeTasks.some(t => t === task)) {
    res.status(400).json({ error: "Unknown X task" }); return;
  }
  const user = await currentUser(req.headers["x-wallet-address"] as string);
  if (!user) { res.status(404).json({ error: "User not found" }); return; }
  const result = await db.transaction(async tx => {
    // All X claims for this account serialize, including across server instances.
    await tx.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, user.id)).for("update");
    const now = new Date();
    const dayKey = task === postTask ? utcDay(now) : "once";
    const [existing] = await tx.select({ id: rewardClaimsTable.id }).from(rewardClaimsTable)
      .where(and(eq(rewardClaimsTable.userId, user.id), eq(rewardClaimsTable.task, task), eq(rewardClaimsTable.dayKey, dayKey)));
    if (!claimable(existing ? dayKey : null, dayKey)) return { claimed: false, points: 0, invites: 0, utcDay: utcDay(now) };
    const reward = xTaskReward(task);
    const teamBoost = await getActiveTeamBoost(tx, user.id, now);
    const breakdown = calculateAccountWideBoost(reward.points, teamBoost, now);
    await tx.insert(rewardClaimsTable).values({ userId: user.id, task, dayKey, points: breakdown.totalPoints, invites: reward.invites });
    await recordPointAward(tx, {
      userId: user.id, source: "x-task", sourceRef: `${task}:${dayKey}`,
      points: breakdown.basePoints, awardedAt: now,
    });
    if (breakdown.bonusPoints > 0 && teamBoost) {
      await recordPointAward(tx, {
        userId: user.id, source: "x-task-team-boost", sourceRef: `${task}:${dayKey}`,
        points: breakdown.bonusPoints, awardedAt: now,
      });
      await recordTeamBoostRewardEvent(tx, {
        userId: user.id,
        campaignKey: teamBoost.campaignKey,
        source: "x-task",
        sourceRef: `${task}:${dayKey}`,
        basePoints: breakdown.basePoints,
        bonusPoints: breakdown.bonusPoints,
        totalPoints: breakdown.totalPoints,
        metadata: { task },
      });
    }
    await tx.insert(streaksTable).values({ userId: user.id, totalPoints: breakdown.totalPoints })
      .onConflictDoUpdate({
        target: streaksTable.userId,
        set: { totalPoints: sql`${streaksTable.totalPoints} + ${breakdown.totalPoints}` },
      });
    return {
      claimed: true,
      points: breakdown.totalPoints,
      basePoints: breakdown.basePoints,
      bonusPoints: breakdown.bonusPoints,
      teamBoosted: breakdown.boosted,
      invites: reward.invites,
      utcDay: utcDay(now),
    };
  });
  res.json(result);
});

export default router;