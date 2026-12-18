import { sql } from "drizzle-orm";
import { db } from "./index";

export const MINT_RULES_VERSION = "single-checklist-v2";

export function mintEligibility(counts: {
  verifiedMember: boolean; checkinDays: number; publicPosts: number; subscriberPosts: number;
  qualifiedReferrals: number;
}) {
  return { ...counts,
    eligible: counts.verifiedMember && counts.checkinDays >= 2 && counts.publicPosts >= 1 &&
      counts.subscriberPosts >= 1 && counts.qualifiedReferrals >= 1,
    reviewRequired: true, rulesVersion: MINT_RULES_VERSION };
}

/** Read-only counts from server verified evidence, never client flags or Shields. */
export async function getMintChecklist(userId: number) {
  const result = await db.execute(sql`
    SELECT
      EXISTS (SELECT 1 FROM users u JOIN verified_registrations v ON v.user_id=u.id
        AND v.tx_hash=lower(u.registration_tx_hash) WHERE u.id=${userId}) AS verified,
      (SELECT count(DISTINCT (block_timestamp AT TIME ZONE 'UTC')::date)::int
        FROM chain_reward_claims WHERE user_id=${userId} AND kind='checkin'
        AND block_timestamp <= now()) AS checkins,
      (SELECT count(*)::int FROM posts WHERE author_id=${userId} AND is_paid=false
        AND chain_verified_at IS NOT NULL AND on_chain_tx_hash IS NOT NULL) AS public_posts,
      (SELECT count(*)::int FROM posts WHERE author_id=${userId} AND is_paid=true
        AND chain_verified_at IS NOT NULL AND on_chain_tx_hash IS NOT NULL) AS subscriber_posts,
      (SELECT count(DISTINCT u.id)::int FROM invite_codes i
        JOIN users u ON u.id=i.used_by_id
        JOIN verified_registrations v ON v.user_id=u.id AND v.tx_hash=lower(u.registration_tx_hash)
        WHERE i.owner_id=${userId} AND u.id<>${userId} AND i.used_at IS NOT NULL) AS referrals
  `);
  const row = result.rows[0]!;
  return mintEligibility({
    verifiedMember: row.verified === true, checkinDays: Number(row.checkins),
    publicPosts: Number(row.public_posts), subscriberPosts: Number(row.subscriber_posts),
    qualifiedReferrals: Number(row.referrals),
  });
}
