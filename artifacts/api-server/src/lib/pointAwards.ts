import { db, pointAwardsTable } from "@workspace/db";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Store only positive, newly earned awards; sourceRef makes retries idempotent. */
export async function recordPointAward(
  tx: Tx,
  input: { userId: number; source: string; sourceRef: string; points: number; awardedAt: Date },
): Promise<void> {
  if (!Number.isSafeInteger(input.points) || input.points <= 0) return;
  await tx.insert(pointAwardsTable).values(input).onConflictDoNothing();
}
