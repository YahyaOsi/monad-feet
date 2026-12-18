import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db, pool, dailyDropsTable, postsTable } from "@workspace/db";

// Operator-only CLI, deliberately not a web API or a deploy/build hook.
const [day, id] = process.argv.slice(2);
const today = new Date().toISOString().slice(0, 10);
if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !Number.isFinite(Date.parse(`${day}T00:00:00Z`)) ||
    new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day ||
    day <= today || !id || !/^[1-9][0-9]*$/.test(id) || !Number.isSafeInteger(Number(id))) {
  throw new Error("Usage: schedule-daily-drop YYYY-MM-DD PUBLIC_POST_ID. Choose a future UTC day.");
}
try {
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(28119, 1)`);
    const [post] = await tx.select({ id: postsTable.id }).from(postsTable).where(and(
      eq(postsTable.id, Number(id)), eq(postsTable.isPaid, false),
      isNotNull(postsTable.chainVerifiedAt), isNotNull(postsTable.onChainTxHash)));
    if (!post) throw new Error("Choose a published public post with verified chain evidence");
    await tx.insert(dailyDropsTable).values({ dayKey: day, postId: post.id })
      .onConflictDoUpdate({ target: dailyDropsTable.dayKey, set: { postId: post.id } });
  });
  console.log(`Daily Drop scheduled for ${day}.`);
} finally { await pool.end(); }
