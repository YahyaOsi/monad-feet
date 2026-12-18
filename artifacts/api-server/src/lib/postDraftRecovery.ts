import { and, eq, isNull } from "drizzle-orm";
import { decodeFunctionData } from "viem";
import { db, postDraftsTable } from "@workspace/db";
import { gameRpc, InvalidReceiptError } from "./gameChain";
import { REGISTRY } from "./chainConfig";
import { socialAbi } from "./socialChain";

/** A receipt may release only the exact intent that was read before RPC work. */
export async function resolveDraftSubmission(
  draft: typeof postDraftsTable.$inferSelect, wallet: string,
  suppliedHash?: string, suppliedVersion?: number, historicalUri?: string,
) {
  const current = () => ({ state: draft.submissionState, submittedTxHash: draft.submittedTxHash });
  const hash = draft.submittedTxHash ?? (["submitting", "unknown"].includes(draft.submissionState) &&
    suppliedVersion === draft.submissionVersion ? suppliedHash : undefined);
  if (!hash) return current();
  const receipt = await gameRpc.getTransactionReceipt({ hash: hash as `0x${string}` }).catch(error => {
    if (error?.name === "TransactionReceiptNotFoundError") return null;
    throw error;
  });
  if (!receipt || receipt.status !== "reverted") return { state: "pending", submittedTxHash: hash };
  if (receipt.from.toLowerCase() !== wallet.toLowerCase() || receipt.to?.toLowerCase() !== REGISTRY.toLowerCase()) {
    return { state: "pending", submittedTxHash: hash };
  }
  const transaction = await gameRpc.getTransaction({ hash: hash as `0x${string}` });
  const decoded = decodeFunctionData({ abi: socialAbi, data: transaction.input });
  if (transaction.from.toLowerCase() !== wallet.toLowerCase() || transaction.to?.toLowerCase() !== REGISTRY.toLowerCase() ||
      decoded.functionName !== "createPost" || decoded.args[0] !== BigInt(draft.id) ||
      ![draft.contentUri, historicalUri].includes(String(decoded.args[1]))) {
    throw new InvalidReceiptError("The reverted transaction does not match this draft. Its submission remains protected.");
  }
  const [changed] = await db.update(postDraftsTable).set({ submissionState: "reverted", submittedTxHash: null, submissionAttempt: null })
    .where(and(eq(postDraftsTable.id, draft.id), eq(postDraftsTable.authorId, draft.authorId),
      eq(postDraftsTable.submissionVersion, draft.submissionVersion),
      eq(postDraftsTable.submissionState, draft.submissionState),
      draft.submittedTxHash === null ? isNull(postDraftsTable.submittedTxHash) : eq(postDraftsTable.submittedTxHash, draft.submittedTxHash)))
    .returning();
  // A newer browser may have acquired or updated this draft while RPC ran.
  const latest = changed ?? (await db.select().from(postDraftsTable)
    .where(and(eq(postDraftsTable.id, draft.id), eq(postDraftsTable.authorId, draft.authorId))))[0];
  if (!latest) throw new Error("Draft status changed. Retry recovery.");
  return { state: latest.submissionState, submittedTxHash: latest.submittedTxHash };
}
