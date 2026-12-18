import { and, asc, eq, gte, isNotNull, lt, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  db,
  usersTable,
  verifiedRegistrationsTable,
  postsTable,
  inviteCodesTable,
  streaksTable,
  pointAwardsTable,
  notificationsTable,
  communityCampaignDistributionsTable,
} from "@workspace/db";
import {
  DECEMBER_CAMPAIGN_END_EXCLUSIVE,
  DECEMBER_CAMPAIGN_KEY,
  DECEMBER_CAMPAIGN_NOTIFICATION_TITLE,
  DECEMBER_CAMPAIGN_SOURCES,
  DECEMBER_CAMPAIGN_START,
  buildDecemberCampaignNotificationBody,
  calculateContentRewards,
  calculateInvitationRewards,
  type EligibleCampaignInvitee,
  type EligibleCampaignPost,
} from "./decemberCampaignRules";
import { logger } from "./logger";

export * from "./decemberCampaignRules";

type DbOrTx = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface DecemberCampaignUserPreview {
  userId: number;
  username: string | null;
  publicPostCount: number;
  exclusivePostCount: number;
  totalPostCount: number;
  milestoneBonusPoints: number;
  additionalPublicCount: number;
  additionalPublicPoints: number;
  additionalExclusiveCount: number;
  additionalExclusivePoints: number;
  contentRewardPoints: number;
  invitedFriendsCount: number;
  invitationRewardPoints: number;
  totalRewardPoints: number;
  orderedPostIds: number[];
  eligibleInviteeUserIds: number[];
}

export interface DecemberCampaignExcludedUser {
  userId: number;
  username: string | null;
  publicPostCount: number;
  exclusivePostCount: number;
  totalPostCount: number;
  reason: string;
}

export interface DecemberCampaignPreview {
  campaignKey: string;
  periodStartUtc: string;
  periodEndExclusiveUtc: string;
  eligibleUsers: DecemberCampaignUserPreview[];
  excludedUsers: DecemberCampaignExcludedUser[];
  totals: {
    eligibleUserCount: number;
    milestoneUserCount: number;
    totalPublicPosts: number;
    totalExclusivePosts: number;
    totalPosts: number;
    totalMilestonePoints: number;
    totalAdditionalPublicPoints: number;
    totalAdditionalExclusivePoints: number;
    totalContentPoints: number;
    totalInvitedFriends: number;
    totalInvitationPoints: number;
    totalCampaignPoints: number;
  };
}

/**
 * Inspect actual database records for December 1–12, 2026 (inclusive) and
 * compute the exact reward preview for every user without mutating any data.
 */
export async function computeDecemberCampaignPreview(
  conn: DbOrTx = db,
  options?: {
    campaignKey?: string;
    start?: Date;
    endExclusive?: Date;
  },
): Promise<DecemberCampaignPreview> {
  const campaignKey = options?.campaignKey ?? DECEMBER_CAMPAIGN_KEY;
  const start = options?.start ?? DECEMBER_CAMPAIGN_START;
  const endExclusive = options?.endExclusive ?? DECEMBER_CAMPAIGN_END_EXCLUSIVE;

  // 1. Eligible published posts: verified on-chain, authored by verified registered members.
  const postRows = await conn
    .select({
      postId: postsTable.id,
      authorId: postsTable.authorId,
      username: usersTable.username,
      isPaid: postsTable.isPaid,
      createdAt: postsTable.createdAt,
    })
    .from(postsTable)
    .innerJoin(usersTable, eq(usersTable.id, postsTable.authorId))
    .innerJoin(verifiedRegistrationsTable, eq(verifiedRegistrationsTable.userId, postsTable.authorId))
    .where(
      and(
        isNotNull(postsTable.chainVerifiedAt),
        isNotNull(postsTable.onChainTxHash),
        gte(postsTable.createdAt, start),
        lt(postsTable.createdAt, endExclusive),
      ),
    )
    .orderBy(asc(postsTable.authorId), asc(postsTable.createdAt), asc(postsTable.id));

  // 2. Eligible invitation registrations: verified owner, verified invitee, non-self, invite admission, in window.
  const ownerUsers = alias(usersTable, "owner_users");
  const ownerVerified = alias(verifiedRegistrationsTable, "owner_verified");
  const inviteeUsers = alias(usersTable, "invitee_users");
  const inviteeVerified = alias(verifiedRegistrationsTable, "invitee_verified");

  const inviteRows = await conn
    .select({
      inviteCodeId: inviteCodesTable.id,
      ownerUserId: ownerUsers.id,
      ownerUsername: ownerUsers.username,
      ownerWallet: ownerUsers.walletAddress,
      inviteeUserId: inviteeUsers.id,
      inviteeWallet: inviteeUsers.walletAddress,
      effectiveUsedAt: sql<Date>`COALESCE(${inviteCodesTable.usedAt}, ${inviteeUsers.createdAt})`,
    })
    .from(inviteCodesTable)
    .innerJoin(ownerUsers, eq(ownerUsers.id, inviteCodesTable.ownerId))
    .innerJoin(ownerVerified, eq(ownerVerified.userId, ownerUsers.id))
    .innerJoin(inviteeUsers, eq(inviteeUsers.id, inviteCodesTable.usedById))
    .innerJoin(inviteeVerified, eq(inviteeVerified.userId, inviteeUsers.id))
    .where(
      and(
        isNotNull(inviteCodesTable.ownerId),
        isNotNull(inviteCodesTable.usedById),
        ne(inviteCodesTable.ownerId, inviteCodesTable.usedById),
        eq(inviteeUsers.admissionMethod, "invite"),
        sql`COALESCE(${inviteCodesTable.usedAt}, ${inviteeUsers.createdAt}) >= ${start}`,
        sql`COALESCE(${inviteCodesTable.usedAt}, ${inviteeUsers.createdAt}) < ${endExclusive}`,
      ),
    )
    .orderBy(asc(inviteCodesTable.ownerId), asc(inviteCodesTable.id));

  const postsByUser = new Map<number, { username: string | null; posts: EligibleCampaignPost[] }>();
  for (const row of postRows) {
    const entry = postsByUser.get(row.authorId) ?? { username: row.username, posts: [] };
    entry.posts.push({
      id: row.postId,
      isPaid: row.isPaid,
      createdAt: new Date(row.createdAt),
    });
    postsByUser.set(row.authorId, entry);
  }

  const invitesByOwner = new Map<
    number,
    { username: string | null; invitees: EligibleCampaignInvitee[] }
  >();
  // Also enforce global uniqueness of each referred account so the same invitee can never count twice.
  const globalSeenInviteeIds = new Set<number>();
  const globalSeenInviteeWallets = new Set<string>();
  for (const row of inviteRows) {
    const inviteeWallet = row.inviteeWallet.trim().toLowerCase();
    if (globalSeenInviteeIds.has(row.inviteeUserId)) continue;
    if (inviteeWallet && globalSeenInviteeWallets.has(inviteeWallet)) continue;
    globalSeenInviteeIds.add(row.inviteeUserId);
    if (inviteeWallet) globalSeenInviteeWallets.add(inviteeWallet);

    const entry = invitesByOwner.get(row.ownerUserId) ?? {
      username: row.ownerUsername,
      invitees: [],
    };
    entry.invitees.push({
      inviteCodeId: row.inviteCodeId,
      inviteeUserId: row.inviteeUserId,
      inviteeWalletAddress: row.inviteeWallet,
      ownerUserId: row.ownerUserId,
      ownerWalletAddress: row.ownerWallet,
    });
    invitesByOwner.set(row.ownerUserId, entry);
  }

  const allCandidateUserIds = new Set<number>([
    ...postsByUser.keys(),
    ...invitesByOwner.keys(),
  ]);

  const eligibleUsers: DecemberCampaignUserPreview[] = [];
  const excludedUsers: DecemberCampaignExcludedUser[] = [];

  for (const userId of [...allCandidateUserIds].sort((a, b) => a - b)) {
    const postEntry = postsByUser.get(userId);
    const inviteEntry = invitesByOwner.get(userId);
    const username = postEntry?.username ?? inviteEntry?.username ?? null;

    const content = calculateContentRewards(postEntry?.posts ?? []);
    const invitations = calculateInvitationRewards(inviteEntry?.invitees ?? []);
    const totalRewardPoints = content.contentRewardPoints + invitations.invitationRewardPoints;

    if (totalRewardPoints <= 0) {
      excludedUsers.push({
        userId,
        username,
        publicPostCount: content.publicPostCount,
        exclusivePostCount: content.exclusivePostCount,
        totalPostCount: content.totalPostCount,
        reason:
          content.totalPostCount > 0
            ? `Published ${content.totalPostCount} eligible post${content.totalPostCount === 1 ? "" : "s"} (minimum 3 required) and 0 eligible invitations`
            : "0 eligible rewards",
      });
      continue;
    }

    eligibleUsers.push({
      userId,
      username,
      publicPostCount: content.publicPostCount,
      exclusivePostCount: content.exclusivePostCount,
      totalPostCount: content.totalPostCount,
      milestoneBonusPoints: content.milestoneBonusPoints,
      additionalPublicCount: content.additionalPublicCount,
      additionalPublicPoints: content.additionalPublicPoints,
      additionalExclusiveCount: content.additionalExclusiveCount,
      additionalExclusivePoints: content.additionalExclusivePoints,
      contentRewardPoints: content.contentRewardPoints,
      invitedFriendsCount: invitations.invitedFriendsCount,
      invitationRewardPoints: invitations.invitationRewardPoints,
      totalRewardPoints,
      orderedPostIds: content.orderedPostIds,
      eligibleInviteeUserIds: invitations.eligibleInviteeUserIds,
    });
  }

  eligibleUsers.sort((a, b) => b.totalRewardPoints - a.totalRewardPoints || a.userId - b.userId);

  const totals = eligibleUsers.reduce(
    (acc, u) => {
      acc.eligibleUserCount += 1;
      if (u.milestoneBonusPoints > 0) acc.milestoneUserCount += 1;
      acc.totalPublicPosts += u.publicPostCount;
      acc.totalExclusivePosts += u.exclusivePostCount;
      acc.totalPosts += u.totalPostCount;
      acc.totalMilestonePoints += u.milestoneBonusPoints;
      acc.totalAdditionalPublicPoints += u.additionalPublicPoints;
      acc.totalAdditionalExclusivePoints += u.additionalExclusivePoints;
      acc.totalContentPoints += u.contentRewardPoints;
      acc.totalInvitedFriends += u.invitedFriendsCount;
      acc.totalInvitationPoints += u.invitationRewardPoints;
      acc.totalCampaignPoints += u.totalRewardPoints;
      return acc;
    },
    {
      eligibleUserCount: 0,
      milestoneUserCount: 0,
      totalPublicPosts: 0,
      totalExclusivePosts: 0,
      totalPosts: 0,
      totalMilestonePoints: 0,
      totalAdditionalPublicPoints: 0,
      totalAdditionalExclusivePoints: 0,
      totalContentPoints: 0,
      totalInvitedFriends: 0,
      totalInvitationPoints: 0,
      totalCampaignPoints: 0,
    },
  );

  return {
    campaignKey,
    periodStartUtc: start.toISOString(),
    periodEndExclusiveUtc: endExclusive.toISOString(),
    eligibleUsers,
    excludedUsers,
    totals,
  };
}

export interface DecemberCampaignDistributionResult {
  campaignKey: string;
  processedUsers: number;
  newlyCreditedUsers: number;
  newlyNotifiedUsers: number;
  pointsDistributedThisRun: number;
  preview: DecemberCampaignPreview;
}

/**
 * Idempotently and atomically distribute the December 2026 Community Activity Rewards Campaign.
 * - Computes eligible rewards directly from verified production records.
 * - Uses an advisory lock and per-user transactions so restarts or interruptions never duplicate payouts.
 * - Credits points via separate, traceable `point_awards` rows and atomic `streaks.total_points` increments.
 * - Sends each eligible user's personalized thank-you notification strictly after points are credited.
 */
export async function runDecemberCampaignDistribution(options?: {
  campaignKey?: string;
  start?: Date;
  endExclusive?: Date;
  now?: Date;
}): Promise<DecemberCampaignDistributionResult> {
  const campaignKey = options?.campaignKey ?? DECEMBER_CAMPAIGN_KEY;
  const now = options?.now ?? new Date();
  const preview = await computeDecemberCampaignPreview(db, {
    campaignKey,
    start: options?.start,
    endExclusive: options?.endExclusive,
  });

  let newlyCreditedUsers = 0;
  let newlyNotifiedUsers = 0;
  let pointsDistributedThisRun = 0;

  for (const userReward of preview.eligibleUsers) {
    await db.transaction(async (tx) => {
      // Serialize campaign distribution for this user across concurrent instances/retries.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(90422, ${userReward.userId})`);
      await tx
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.id, userReward.userId))
        .for("update");

      let [dist] = await tx
        .select()
        .from(communityCampaignDistributionsTable)
        .where(
          and(
            eq(communityCampaignDistributionsTable.campaignKey, campaignKey),
            eq(communityCampaignDistributionsTable.userId, userReward.userId),
          ),
        )
        .for("update");

      if (!dist) {
        [dist] = await tx
          .insert(communityCampaignDistributionsTable)
          .values({
            campaignKey,
            userId: userReward.userId,
            usernameSnapshot: userReward.username,
            publicPostCount: userReward.publicPostCount,
            exclusivePostCount: userReward.exclusivePostCount,
            totalPostCount: userReward.totalPostCount,
            milestoneBonusPoints: userReward.milestoneBonusPoints,
            additionalPublicPoints: userReward.additionalPublicPoints,
            additionalExclusivePoints: userReward.additionalExclusivePoints,
            contentRewardPoints: userReward.contentRewardPoints,
            invitedFriendsCount: userReward.invitedFriendsCount,
            invitationRewardPoints: userReward.invitationRewardPoints,
            totalRewardPoints: userReward.totalRewardPoints,
            auditPayload: {
              orderedPostIds: userReward.orderedPostIds,
              eligibleInviteeUserIds: userReward.eligibleInviteeUserIds,
              additionalPublicCount: userReward.additionalPublicCount,
              additionalExclusiveCount: userReward.additionalExclusiveCount,
            },
          })
          .returning();
      }

      // Step 1: Credit points & record separate traceable reward transactions (idempotent).
      if (!dist.creditedAt) {
        const awardEntries: Array<{ source: string; sourceRef: string; points: number }> = [];
        if (dist.milestoneBonusPoints > 0) {
          awardEntries.push({
            source: DECEMBER_CAMPAIGN_SOURCES.contentMilestone,
            sourceRef: `${campaignKey}:content-milestone`,
            points: dist.milestoneBonusPoints,
          });
        }
        if (dist.additionalPublicPoints > 0) {
          awardEntries.push({
            source: DECEMBER_CAMPAIGN_SOURCES.publicContent,
            sourceRef: `${campaignKey}:public-content`,
            points: dist.additionalPublicPoints,
          });
        }
        if (dist.additionalExclusivePoints > 0) {
          awardEntries.push({
            source: DECEMBER_CAMPAIGN_SOURCES.exclusiveContent,
            sourceRef: `${campaignKey}:exclusive-content`,
            points: dist.additionalExclusivePoints,
          });
        }
        if (dist.invitationRewardPoints > 0) {
          awardEntries.push({
            source: DECEMBER_CAMPAIGN_SOURCES.invitationReferral,
            sourceRef: `${campaignKey}:invitation-referral`,
            points: dist.invitationRewardPoints,
          });
        }

        let newlyInsertedPoints = 0;
        for (const entry of awardEntries) {
          const inserted = await tx
            .insert(pointAwardsTable)
            .values({
              userId: userReward.userId,
              source: entry.source,
              sourceRef: entry.sourceRef,
              points: entry.points,
              awardedAt: now,
            })
            .onConflictDoNothing()
            .returning({ points: pointAwardsTable.points });
          for (const row of inserted) {
            newlyInsertedPoints += row.points;
          }
        }

        if (newlyInsertedPoints > 0) {
          await tx
            .insert(streaksTable)
            .values({
              userId: userReward.userId,
              totalPoints: newlyInsertedPoints,
            })
            .onConflictDoUpdate({
              target: streaksTable.userId,
              set: {
                totalPoints: sql`${streaksTable.totalPoints} + ${newlyInsertedPoints}`,
              },
            });
          newlyCreditedUsers += 1;
          pointsDistributedThisRun += newlyInsertedPoints;
        }

        [dist] = await tx
          .update(communityCampaignDistributionsTable)
          .set({ creditedAt: now })
          .where(eq(communityCampaignDistributionsTable.id, dist.id))
          .returning();
      }

      // Step 2: Send personalized thank-you notification strictly after points are credited.
      if (dist.creditedAt && !dist.notificationSentAt && dist.totalRewardPoints > 0) {
        const body = buildDecemberCampaignNotificationBody({
          totalReward: dist.totalRewardPoints,
          contentRewards: dist.contentRewardPoints,
          invitationRewards: dist.invitationRewardPoints,
        });
        await tx.insert(notificationsTable).values({
          userId: userReward.userId,
          type: "system",
          title: DECEMBER_CAMPAIGN_NOTIFICATION_TITLE,
          body,
          resourceType: "december_campaign",
          read: false,
        });
        await tx
          .update(communityCampaignDistributionsTable)
          .set({ notificationSentAt: now })
          .where(eq(communityCampaignDistributionsTable.id, dist.id));
        newlyNotifiedUsers += 1;
      }
    });
  }

  if (newlyCreditedUsers > 0 || newlyNotifiedUsers > 0) {
    logger.info(
      {
        campaignKey,
        newlyCreditedUsers,
        newlyNotifiedUsers,
        pointsDistributedThisRun,
      },
      "December Community Activity Rewards Campaign distribution completed",
    );
  }

  return {
    campaignKey,
    processedUsers: preview.eligibleUsers.length,
    newlyCreditedUsers,
    newlyNotifiedUsers,
    pointsDistributedThisRun,
    preview,
  };
}

let decemberCampaignSynced = false;
let decemberCampaignPromise: Promise<void> | null = null;

/**
 * Memoized, retry-safe guard ensuring the December 2026 Community Activity Rewards
 * distribution runs at least once per server lifecycle even if cold-start DB connections
 * fail at boot. Safe to call from startup maintenance and request handlers.
 */
export async function ensureDecemberCampaignDistributed(): Promise<void> {
  if (decemberCampaignSynced) {
    return;
  }
  if (!decemberCampaignPromise) {
    decemberCampaignPromise = runDecemberCampaignDistribution()
      .then(() => {
        decemberCampaignSynced = true;
      })
      .catch((err) => {
        logger.error({ err }, "December campaign distribution attempt failed; will retry");
      })
      .finally(() => {
        decemberCampaignPromise = null;
      });
  }
  await decemberCampaignPromise;
}
