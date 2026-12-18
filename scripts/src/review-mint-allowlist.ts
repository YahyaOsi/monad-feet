import { db, usersTable, mintAllowlistReviewsTable, pool } from "@workspace/db";
import { getMintChecklist, MINT_RULES_VERSION } from "@workspace/db/mintChecklist";

// Authorized workspace access only. This records a REVIEW, never a final list.
const [flag, ...noteParts] = process.argv.slice(2);
const note = noteParts.join(" ").trim();
if (flag !== "--record" || note.length < 10 || note.length > 500) {
  throw new Error("Use review-mint-allowlist --record with an operator review note of 10 to 500 characters");
}
try {
  const candidates = [];
  const members = await db.select({ id: usersTable.id, admissionMethod: usersTable.admissionMethod }).from(usersTable);
  for (const member of members) {
    const evidence = await getMintChecklist(member.id);
    if (evidence.eligible) candidates.push({
      userId: member.id, ...evidence,
      needsCurrentOwnershipReview: member.admissionMethod === "chog",
    });
  }
  const [review] = await db.insert(mintAllowlistReviewsTable).values({
    rulesVersion: MINT_RULES_VERSION, operatorNote: note, candidates,
  }).returning({ id: mintAllowlistReviewsTable.id });
  console.log(`Recorded review ${review.id} with ${candidates.length} candidates. No allocation or mint permission was granted. Revalidate evidence and current membership before any owner approved finalization.`);
} finally { await pool.end(); }
