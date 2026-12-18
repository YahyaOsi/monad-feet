import { and, desc, eq, isNotNull, lte } from "drizzle-orm";
import { db, dailyDropsTable, postsTable, usersTable, rewardClaimsTable } from "@workspace/db";
import { dayKey, currentProtectedStreak } from "./shieldRules";
import { reconcileShield } from "./streakShields";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export async function dailyDrop(at = new Date(), connection: typeof db | Transaction = db) {
  const day = dayKey(at);
  const [scheduled] = await connection.select().from(dailyDropsTable).where(eq(dailyDropsTable.dayKey, day));
  const publicProof = and(eq(postsTable.isPaid, false), isNotNull(postsTable.chainVerifiedAt),
    isNotNull(postsTable.onChainTxHash), lte(postsTable.createdAt, at));
  const selection = {
    postId: postsTable.id, creatorId: usersTable.id, creatorName: usersTable.name,
    creatorUsername: usersTable.username, teaser: postsTable.content,
  };
  let items = scheduled ? await connection.select(selection).from(postsTable)
    .innerJoin(usersTable, eq(usersTable.id, postsTable.authorId))
    .where(and(publicProof, eq(postsTable.id, scheduled.postId))) : [];
  const featured = items.length === 1;
  if (!featured) items = await connection.select(selection).from(postsTable)
    .innerJoin(usersTable, eq(usersTable.id, postsTable.authorId))
    .where(publicProof).orderBy(desc(postsTable.createdAt), desc(postsTable.id)).limit(3);
  return { dayKey: day, resetsAt: new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString(),
    featured, items: items.map(item => ({ ...item, teaser: item.teaser.slice(0, 280) })) };
}

export async function dropStatus(tx: Transaction, userId: number, day: string) {
  const state = await reconcileShield(tx, userId);
  const [claim] = await tx.select({ id: rewardClaimsTable.id }).from(rewardClaimsTable).where(and(
    eq(rewardClaimsTable.userId, userId), eq(rewardClaimsTable.task, "daily_drop"), eq(rewardClaimsTable.dayKey, day)));
  return { dayKey: day, completed: !!claim, shieldAvailable: state.available,
    shieldProgress: state.progress, actualDays: state.actualDays,
    protectedStreak: currentProtectedStreak(state, day), shieldedDays: state.shieldedDays };
}
