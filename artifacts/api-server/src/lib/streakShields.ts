import { and, eq } from "drizzle-orm";
import { db, chainRewardClaimsTable, streakShieldsTable } from "@workspace/db";
import { dayKey, deriveShieldHistory } from "./shieldRules";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Caller owns the users row lock, shared with receipt settlement and Drop claims.
export async function reconcileShield(tx: Transaction, userId: number) {
  const claims = await tx.select({ at: chainRewardClaimsTable.blockTimestamp })
    .from(chainRewardClaimsTable).where(and(
      eq(chainRewardClaimsTable.userId, userId), eq(chainRewardClaimsTable.kind, "checkin")));
  const state = deriveShieldHistory(claims.map(c => dayKey(c.at)));
  await tx.insert(streakShieldsTable).values({ userId, ...state })
    .onConflictDoUpdate({ target: streakShieldsTable.userId, set: state });
  return state;
}
