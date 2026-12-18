import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

export function readFoundingCutover(value: string | undefined): Date | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value)) return null;
  const cutoff = new Date(value);
  return Number.isFinite(+cutoff) && cutoff.toISOString().replace(".000Z", "Z") === value ? cutoff : null;
}

const approvedCutover = readFoundingCutover(process.env.MOFEET_OG_CUTOFF_UTC);

export async function grantFoundingMemberBadge(userId: number, cutoff = approvedCutover, now = new Date()) {
  if (!cutoff || +cutoff > +now) return;
  await db.transaction(async (tx) => {
    // The existing badge table does not have a per-type unique constraint.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(694130037, ${userId})`);
    await tx.execute(sql`
      INSERT INTO badges (user_id, badge_type, label, description, earned_at)
      SELECT u.id, 'og_founding_member', 'OG Founding Member',
             'Verified member from before the MoFeet rebrand.', ${cutoff}
      FROM users u
      JOIN verified_registrations v ON v.user_id = u.id AND v.tx_hash = lower(u.registration_tx_hash)
      WHERE u.id = ${userId} AND u.created_at < ${cutoff} AND v.verified_at < ${cutoff}
        AND NOT EXISTS (
          SELECT 1 FROM badges b WHERE b.user_id = u.id AND b.badge_type = 'og_founding_member'
        )
    `);
  }, { isolationLevel: "read committed" });
}
