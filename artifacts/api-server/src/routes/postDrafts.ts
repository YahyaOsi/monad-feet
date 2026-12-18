import { Router } from "express";
import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { db, postDraftsTable, usersTable } from "@workspace/db";
import { RecordPostSubmissionBody } from "@workspace/api-zod";
import { CHAIN_ID, REGISTRY } from "../lib/chainConfig";

export function draftResponse(draft: typeof postDraftsTable.$inferSelect) {
  return { postId: draft.id, content: draft.content, imageUrl: draft.imageUrl,
    contentUri: draft.contentUri, isPaid: draft.isPaid, hash: draft.submittedTxHash,
    submissionState: draft.submissionState, submissionVersion: draft.submissionVersion, createdAt: draft.createdAt };
}
export function createPostDraftRouter() {
const router = Router();
router.get("/posts/drafts", async (req, res) => {
  const wallet = String(req.headers["x-wallet-address"] ?? "").toLowerCase();
  const [author] = await db.select().from(usersTable).where(eq(usersTable.walletAddress, wallet));
  if (!author) { res.status(401).json({ error: "Signed member session required." }); return; }
  const cursor = req.query.cursor === undefined ? undefined : Number(req.query.cursor);
  if (cursor !== undefined && (!Number.isSafeInteger(cursor) || cursor < 1 || cursor > 2147483647)) {
    res.status(400).json({ error: "Invalid draft cursor." }); return;
  }
  const rows = await db.select().from(postDraftsTable).where(and(
    eq(postDraftsTable.authorId, author.id),
    isNull(postDraftsTable.dismissedAt),
    cursor === undefined ? undefined : lt(postDraftsTable.id, cursor),
    sql`not exists (select 1 from posts p where p.id=${postDraftsTable.id} and p.chain_verified_at is not null)`,
  )).orderBy(desc(postDraftsTable.id)).limit(21);
  const page = rows.slice(0, 20);
  res.json({ drafts: page.map(draftResponse), chainId: CHAIN_ID, contract: REGISTRY,
    nextCursor: rows.length > 20 ? page.at(-1)!.id : null });
});
router.delete("/posts/drafts/:postId", async (req, res) => {
  const rawId = req.params.postId;
  const postId = Number(rawId);
  if (!/^[1-9]\d*$/.test(rawId) || !Number.isSafeInteger(postId) || postId > 2147483647) {
    res.status(400).json({ error: "Invalid draft ID." }); return;
  }
  const wallet = String(req.headers["x-wallet-address"] ?? "").toLowerCase();
  const [author] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.walletAddress, wallet));
  if (!author) { res.status(401).json({ error: "Signed member session required." }); return; }
  const owned = and(eq(postDraftsTable.id, postId), eq(postDraftsTable.authorId, author.id));
  const [deleted] = await db.delete(postDraftsTable).where(and(
    owned, inArray(postDraftsTable.submissionState, ["prepared", "reverted"]), isNull(postDraftsTable.submittedTxHash),
    sql`not exists (select 1 from posts p where p.id=${postDraftsTable.id})`,
  )).returning({ id: postDraftsTable.id });
  if (!deleted) {
    // Absence of a hash cannot prove the wallet never sent a transaction.
    // Remove it from the member's list without destroying recovery evidence.
    const [dismissed] = await db.update(postDraftsTable).set({ dismissedAt: new Date() }).where(and(
      owned, isNull(postDraftsTable.submittedTxHash),
      sql`not exists (select 1 from posts p where p.id=${postDraftsTable.id})`,
    )).returning({ id: postDraftsTable.id });
    if (dismissed) { res.json({ deleted: true }); return; }
    const [draft] = await db.select({ id: postDraftsTable.id }).from(postDraftsTable).where(owned);
    res.status(draft ? 409 : 404).json({ error: draft
      ? "This draft has a recorded transaction or published post. Check its original transaction before removing it."
      : "Draft not found." }); return;
  }
  res.json({ deleted: true });
});
router.post("/posts/drafts/submission", async (req, res) => {
  const wallet = String(req.headers["x-wallet-address"] ?? "").toLowerCase();
  const parsed = RecordPostSubmissionBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid draft submission." }); return; }
  const [author] = await db.select().from(usersTable).where(eq(usersTable.walletAddress, wallet));
  if (!author) { res.status(401).json({ error: "Signed member session required." }); return; }
  const { postId, action, txHash, submissionVersion, attemptId } = parsed.data;
  if ((action === "cancel-start" || (action === "start" && attemptId)) &&
    (!attemptId || submissionVersion === undefined || submissionVersion >= 2147483646)) {
    res.status(400).json({ error: "Invalid wallet attempt." }); return;
  }
  const [draft] = await db.select().from(postDraftsTable).where(and(eq(postDraftsTable.id, postId), eq(postDraftsTable.authorId, author.id)));
  if (!draft) { res.status(404).json({ error: "Draft not found." }); return; }
  const saved = await db.transaction(async tx => {
    const [locked] = await tx.select().from(postDraftsTable).where(eq(postDraftsTable.id, postId)).for("update");
    if (!locked || locked.authorId !== author.id) return null;
    const ready = ["prepared", "reverted"].includes(locked.submissionState) && !locked.submittedTxHash;
    const attemptState = locked.submissionAttempt === `prepared:${attemptId}` ? "prepared" :
      locked.submissionAttempt === `reverted:${attemptId}` ? "reverted" : null;
    if (action === "cancel-start") {
      // This request only comes from the invocation that has not called the
      // wallet. Fence out its delayed start request even if it hasn't arrived.
      const originalVersion = submissionVersion!;
      const notAcquired = ready && locked.submissionVersion === originalVersion;
      const acquired = locked.submissionState === "submitting" && !locked.submittedTxHash &&
        !!attemptState && locked.submissionVersion === originalVersion + 1;
      if (!notAcquired && !acquired) return null;
      return (await tx.update(postDraftsTable).set({
        submissionState: notAcquired ? locked.submissionState : attemptState!,
        submissionVersion: originalVersion + 2, submissionAttempt: null,
      }).where(eq(postDraftsTable.id, postId)).returning())[0];
    }
    if (action === "start") {
      if (locked.dismissedAt) return null;
      // Fresh or independently reverted drafts can acquire one intent without
      // receipt discovery. Unknown and in-flight drafts never reach the wallet.
      if (attemptId && attemptState && locked.submissionState === "submitting" &&
        !locked.submittedTxHash && locked.submissionVersion === submissionVersion! + 1) return locked;
      if (!ready || (attemptId && locked.submissionVersion !== submissionVersion)) return null;
      return (await tx.update(postDraftsTable).set({ submissionState: "submitting", submittedTxHash: null,
        submissionAttempt: attemptId ? `${locked.submissionState}:${attemptId}` : null,
        submissionVersion: locked.submissionVersion + 1 })
        .where(eq(postDraftsTable.id, postId)).returning())[0];
    }
    if (submissionVersion !== locked.submissionVersion) return null;
    if (action === "declined") {
      if (locked.submittedTxHash || locked.submissionState !== "submitting" || (locked.submissionAttempt && !attemptState)) return null;
      return (await tx.update(postDraftsTable).set({ submissionState: locked.submissionAttempt?.startsWith("reverted:") ? "reverted" : "prepared", submissionAttempt: null })
        .where(eq(postDraftsTable.id, postId)).returning())[0];
    }
    if (!txHash || !["submitting", "pending", "unknown"].includes(locked.submissionState) ||
        (locked.submittedTxHash && locked.submittedTxHash !== txHash.toLowerCase())) return null;
    return (await tx.update(postDraftsTable).set({ submissionState: "pending", submissionAttempt: null, submittedTxHash: txHash.toLowerCase() })
      .where(eq(postDraftsTable.id, postId)).returning())[0];
  });
  if (!saved) { res.status(409).json({ error: "This draft may already have a transaction. Recover it or use its original hash." }); return; }
  res.json(draftResponse(saved));
});
return router;
}
export default createPostDraftRouter();
