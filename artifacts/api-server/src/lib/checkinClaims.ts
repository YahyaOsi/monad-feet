import { and, eq, sql } from "drizzle-orm";
import { db, usersTable, streaksTable, chainRewardClaimsTable } from "@workspace/db";
import { REGISTRY } from "./chainConfig";
import { safeNumber } from "./gameChain";
import { dailyCheckinPoints, utcDay } from "../reward-rules";
import { reconcileShield } from "./streakShields";
import { recordPointAward } from "./pointAwards";
import { getActiveTeamBoost, calculateCheckinBoost, recordTeamBoostRewardEvent } from "./teamBoosts";

export async function saveVerifiedCheckin(
  user: { id: number; nftHolder: boolean }, txHash: string, verified: { timestamp: bigint; streak: number },
) {
  return db.transaction(async tx => {
    await tx.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, user.id)).for("update");
    const [claimed] = await tx.select().from(chainRewardClaimsTable).where(and(
      eq(chainRewardClaimsTable.contractAddress, REGISTRY.toLowerCase()), eq(chainRewardClaimsTable.txHash, txHash)));
    let [streak] = await tx.select().from(streaksTable).where(eq(streaksTable.userId, user.id)).for("update");
    if (!streak) [streak] = await tx.insert(streaksTable).values({ userId: user.id }).returning();
    if (claimed) {
      if (claimed.userId !== user.id || claimed.kind !== "checkin") throw new Error("Transaction already claimed");
      await reconcileShield(tx, user.id);
      return streak;
    }
    if (!Number.isSafeInteger(verified.streak) || verified.streak < 1) throw new Error("Invalid confirmed streak");
    const at = new Date(safeNumber(verified.timestamp) * 1000);
    const day = utcDay(at);
    // A late receipt still earns its day's points once, but cannot roll the
    // displayed streak back to an older date.
    const claims = await tx.select({ at: chainRewardClaimsTable.blockTimestamp }).from(chainRewardClaimsTable).where(and(
      eq(chainRewardClaimsTable.userId, user.id), eq(chainRewardClaimsTable.kind, "checkin"),
      eq(chainRewardClaimsTable.contractAddress, REGISTRY.toLowerCase())));
    const alreadyCreditedDay = claims.some(c => utcDay(c.at) === day)
      || (streak.lastCheckin !== null && utcDay(streak.lastCheckin) === day);
    const basePoints = alreadyCreditedDay ? 0 : dailyCheckinPoints(verified.streak, user.nftHolder);
    const teamBoost = basePoints > 0 ? await getActiveTeamBoost(tx, user.id, at) : null;
    const boostEligible = teamBoost && at.getTime() + 60_000 >= teamBoost.activatedAt.getTime() ? teamBoost : null;
    const breakdown = calculateCheckinBoost(basePoints, verified.streak, boostEligible, at);
    const points = breakdown.totalPoints;
    await tx.insert(chainRewardClaimsTable).values({
      contractAddress: REGISTRY.toLowerCase(), txHash, userId: user.id, kind: "checkin",
      pointsAwarded: points, inviteCodes: [], blockTimestamp: at,
    });
    await recordPointAward(tx, { userId: user.id, source: "checkin", sourceRef: txHash.toLowerCase(), points: breakdown.basePoints, awardedAt: at });
    if (breakdown.bonusPoints > 0 && boostEligible) {
      await recordPointAward(tx, { userId: user.id, source: "checkin-team-boost", sourceRef: txHash.toLowerCase(), points: breakdown.bonusPoints, awardedAt: at });
      await recordTeamBoostRewardEvent(tx, {
        userId: user.id,
        campaignKey: boostEligible.campaignKey,
        source: "checkin",
        sourceRef: txHash.toLowerCase(),
        basePoints: breakdown.basePoints,
        bonusPoints: breakdown.bonusPoints,
        totalPoints: breakdown.totalPoints,
        metadata: { consecutiveDay: verified.streak, utcDay: day },
      });
    }
    const isNewest = !streak.lastCheckin || at >= streak.lastCheckin;
    const [saved] = await tx.update(streaksTable).set({
      totalPoints: sql`${streaksTable.totalPoints} + ${points}`,
      longestStreak: Math.max(streak.longestStreak, verified.streak),
      ...(isNewest ? { currentStreak: verified.streak, lastCheckin: at, lastCheckinTxHash: txHash } : {}),
    }).where(eq(streaksTable.userId, user.id)).returning();
    await reconcileShield(tx, user.id);
    return saved;
  });
}
