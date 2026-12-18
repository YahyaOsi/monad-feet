export const DECEMBER_CAMPAIGN_KEY = "december-2026-community-rewards";

/** Campaign activity window: December 1, 2026 00:00:00 UTC through December 12, 2026 23:59:59.999 UTC (inclusive). */
export const DECEMBER_CAMPAIGN_START = new Date("2026-12-01T00:00:00.000Z");
export const DECEMBER_CAMPAIGN_END_EXCLUSIVE = new Date("2026-12-13T00:00:00.000Z");

export const FIRST_THREE_POSTS_BONUS = 20_000;
export const ADDITIONAL_PUBLIC_POST_BONUS = 2_000;
export const ADDITIONAL_EXCLUSIVE_POST_BONUS = 3_000;
export const INVITATION_FRIEND_BONUS = 5_000;

export const DECEMBER_CAMPAIGN_SOURCES = {
  contentMilestone: "December Community Activity Bonus",
  publicContent: "December Public Content Bonus",
  exclusiveContent: "December Exclusive Content Bonus",
  invitationReferral: "December Invitation Referral Bonus",
} as const;

export const DECEMBER_CAMPAIGN_NOTIFICATION_TITLE = "🎉 Thank You for Being Part of MoFeet!";

export interface EligibleCampaignPost {
  id: number;
  isPaid: boolean;
  createdAt: Date;
}

export interface ContentRewardCalculation {
  publicPostCount: number;
  exclusivePostCount: number;
  totalPostCount: number;
  milestoneBonusPoints: number;
  additionalPublicCount: number;
  additionalPublicPoints: number;
  additionalExclusiveCount: number;
  additionalExclusivePoints: number;
  contentRewardPoints: number;
  orderedPostIds: number[];
}

/**
 * Calculate December Community Activity content creation rewards for one user.
 * - Chronological order of publication (`createdAt ASC, id ASC`) determines the first 3 posts.
 * - First 3 qualifying posts unlock a one-time 20,000-point bonus.
 * - Starting from the 4th qualifying post: 2,000 per public post, 3,000 per Exclusive post.
 */
export function calculateContentRewards(posts: readonly EligibleCampaignPost[]): ContentRewardCalculation {
  const ordered = [...posts].sort((a, b) => {
    const diff = a.createdAt.getTime() - b.createdAt.getTime();
    return diff !== 0 ? diff : a.id - b.id;
  });

  let publicPostCount = 0;
  let exclusivePostCount = 0;
  for (const post of ordered) {
    if (post.isPaid) exclusivePostCount += 1;
    else publicPostCount += 1;
  }

  const totalPostCount = ordered.length;
  if (totalPostCount < 3) {
    return {
      publicPostCount,
      exclusivePostCount,
      totalPostCount,
      milestoneBonusPoints: 0,
      additionalPublicCount: 0,
      additionalPublicPoints: 0,
      additionalExclusiveCount: 0,
      additionalExclusivePoints: 0,
      contentRewardPoints: 0,
      orderedPostIds: ordered.map((p) => p.id),
    };
  }

  let additionalPublicCount = 0;
  let additionalExclusiveCount = 0;
  for (const post of ordered.slice(3)) {
    if (post.isPaid) additionalExclusiveCount += 1;
    else additionalPublicCount += 1;
  }

  const milestoneBonusPoints = FIRST_THREE_POSTS_BONUS;
  const additionalPublicPoints = additionalPublicCount * ADDITIONAL_PUBLIC_POST_BONUS;
  const additionalExclusivePoints = additionalExclusiveCount * ADDITIONAL_EXCLUSIVE_POST_BONUS;
  const contentRewardPoints =
    milestoneBonusPoints + additionalPublicPoints + additionalExclusivePoints;

  return {
    publicPostCount,
    exclusivePostCount,
    totalPostCount,
    milestoneBonusPoints,
    additionalPublicCount,
    additionalPublicPoints,
    additionalExclusiveCount,
    additionalExclusivePoints,
    contentRewardPoints,
    orderedPostIds: ordered.map((p) => p.id),
  };
}

export interface EligibleCampaignInvitee {
  inviteCodeId: number;
  inviteeUserId: number;
  inviteeWalletAddress: string;
  ownerUserId: number;
  ownerWalletAddress: string;
}

export interface InvitationRewardCalculation {
  invitedFriendsCount: number;
  invitationRewardPoints: number;
  eligibleInviteeUserIds: number[];
}

/**
 * Calculate December Community Activity invitation rewards for one user.
 * - Excludes self-referrals (by userId or normalized wallet address).
 * - Deduplicates referred accounts by both userId and normalized wallet address.
 * - Awards 5,000 points per unique eligible referred friend.
 */
export function calculateInvitationRewards(
  invitees: readonly EligibleCampaignInvitee[],
): InvitationRewardCalculation {
  const seenUserIds = new Set<number>();
  const seenWallets = new Set<string>();
  const eligibleInviteeUserIds: number[] = [];

  for (const row of invitees) {
    const ownerWallet = row.ownerWalletAddress.trim().toLowerCase();
    const inviteeWallet = row.inviteeWalletAddress.trim().toLowerCase();
    if (row.ownerUserId === row.inviteeUserId) continue;
    if (ownerWallet && inviteeWallet && ownerWallet === inviteeWallet) continue;
    if (seenUserIds.has(row.inviteeUserId)) continue;
    if (inviteeWallet && seenWallets.has(inviteeWallet)) continue;

    seenUserIds.add(row.inviteeUserId);
    if (inviteeWallet) seenWallets.add(inviteeWallet);
    eligibleInviteeUserIds.push(row.inviteeUserId);
  }

  const invitedFriendsCount = eligibleInviteeUserIds.length;
  return {
    invitedFriendsCount,
    invitationRewardPoints: invitedFriendsCount * INVITATION_FRIEND_BONUS,
    eligibleInviteeUserIds,
  };
}

export function formatPoints(points: number): string {
  return points.toLocaleString("en-US");
}

/**
 * Build the personalized thank-you notification body.
 * Only includes content or invitation breakdown lines when > 0.
 */
export function buildDecemberCampaignNotificationBody(input: {
  totalReward: number;
  contentRewards: number;
  invitationRewards: number;
}): string {
  const breakdownLines: string[] = [];
  if (input.contentRewards > 0) {
    breakdownLines.push(`- Content creation rewards: ${formatPoints(input.contentRewards)} points.`);
  }
  if (input.invitationRewards > 0) {
    breakdownLines.push(`- Invitation rewards: ${formatPoints(input.invitationRewards)} points.`);
  }

  const sections = [
    "We appreciate having you as part of the MoFeet community! ❤️",
    "Your activity, content, and support help MoFeet grow every day.",
    `As a thank-you for your contributions during December, we've credited ${formatPoints(input.totalReward)} points to your account!`,
  ];

  if (breakdownLines.length > 0) {
    sections.push(`Your rewards include:\n\n${breakdownLines.join("\n")}`);
  }

  sections.push(
    "Thank you for creating, sharing, inviting friends, and helping us build this community.",
    "We're just getting started, and we're happy to have you growing with us!",
    "Keep creating, keep inviting, and keep being part of MoFeet! 🚀",
  );

  return sections.join("\n\n");
}
