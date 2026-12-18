import { desc, eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  db,
  usersTable,
  inviteCodesTable,
  notificationsTable,
  streaksTable,
  teamMemberBoostsTable,
  teamMemberBoostEventsTable,
  type TeamMemberBoost,
} from "@workspace/db";
import {
  TEAM_BOOST_CAMPAIGN_KEY,
  TEAM_BOOST_DEFAULTS,
  TEAM_BOOST_EXPIRES_AT,
  TEAM_BOOST_NOTIFICATION_BODY,
  TEAM_BOOST_NOTIFICATION_TITLE,
  TEAM_BOOST_TARGET_USERNAMES,
  isTeamBoostActive,
  calculateProgressiveCheckinBonus,
  nextCheckinConsecutiveDay,
} from "./teamBoostRules";
import { logger } from "./logger";

export * from "./teamBoostRules";

type DbOrTx = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Fetch active, non-expired team boost config for a user. Returns null when inactive or expired. */
export async function getActiveTeamBoost(
  conn: DbOrTx,
  userId: number,
  now: Date = new Date(),
): Promise<TeamMemberBoost | null> {
  const [boost] = await conn
    .select()
    .from(teamMemberBoostsTable)
    .where(eq(teamMemberBoostsTable.userId, userId));
  if (!boost || !isTeamBoostActive(boost, now)) return null;
  return boost;
}

/** Record an idempotent reward breakdown event in the team boost audit trail. */
export async function recordTeamBoostRewardEvent(
  tx: Tx,
  input: {
    userId: number;
    campaignKey: string;
    source: string;
    sourceRef: string;
    basePoints: number;
    bonusPoints: number;
    totalPoints: number;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await tx
    .insert(teamMemberBoostEventsTable)
    .values({
      userId: input.userId,
      campaignKey: input.campaignKey,
      eventType: "reward_applied",
      source: input.source,
      sourceRef: input.sourceRef,
      basePoints: input.basePoints,
      bonusPoints: input.bonusPoints,
      totalPoints: input.totalPoints,
      metadata: input.metadata ?? {},
    })
    .onConflictDoNothing();
}

export interface TeamBoostMemberStatus {
  userId: number;
  username: string | null;
  active: boolean;
  campaignKey: string;
  invitationRewardPoints: number;
  accountWideBonusPercent: number;
  checkinBonusStart: number;
  checkinBonusCap: number;
  nextCheckinConsecutiveDay: number;
  nextCheckinBonusPoints: number;
  checkedInToday: boolean;
  extraInviteCodes: number;
  activatedAt: string;
  expiresAt: string;
  codesGrantedAt: string | null;
  notificationSentAt: string | null;
  history: Array<{
    id: number;
    eventType: string;
    source: string;
    sourceRef: string;
    basePoints: number;
    bonusPoints: number;
    totalPoints: number;
    createdAt: string;
  }>;
}

/**
 * Return the authenticated member's current team boost state.
 * Returns null if the user has no boost or if the boost has expired.
 */
export async function getTeamBoostStatusForUser(
  userId: number,
  now: Date = new Date(),
): Promise<TeamBoostMemberStatus | null> {
  const [row] = await db
    .select({
      boost: teamMemberBoostsTable,
      username: usersTable.username,
      currentStreak: streaksTable.currentStreak,
      lastCheckin: streaksTable.lastCheckin,
    })
    .from(teamMemberBoostsTable)
    .innerJoin(usersTable, eq(usersTable.id, teamMemberBoostsTable.userId))
    .leftJoin(streaksTable, eq(streaksTable.userId, teamMemberBoostsTable.userId))
    .where(eq(teamMemberBoostsTable.userId, userId));

  if (!row || !isTeamBoostActive(row.boost, now)) {
    return null;
  }

  const { checkedInToday, nextDay } = nextCheckinConsecutiveDay(
    row.currentStreak ?? 0,
    row.lastCheckin ?? null,
    now,
  );
  const nextCheckinBonusPoints = calculateProgressiveCheckinBonus(nextDay, row.boost, now);

  const history = await db
    .select({
      id: teamMemberBoostEventsTable.id,
      eventType: teamMemberBoostEventsTable.eventType,
      source: teamMemberBoostEventsTable.source,
      sourceRef: teamMemberBoostEventsTable.sourceRef,
      basePoints: teamMemberBoostEventsTable.basePoints,
      bonusPoints: teamMemberBoostEventsTable.bonusPoints,
      totalPoints: teamMemberBoostEventsTable.totalPoints,
      createdAt: teamMemberBoostEventsTable.createdAt,
    })
    .from(teamMemberBoostEventsTable)
    .where(eq(teamMemberBoostEventsTable.userId, userId))
    .orderBy(desc(teamMemberBoostEventsTable.createdAt))
    .limit(20);

  return {
    userId,
    username: row.username,
    active: true,
    campaignKey: row.boost.campaignKey,
    invitationRewardPoints: row.boost.invitationRewardPoints,
    accountWideBonusPercent: row.boost.accountWideBonusPercent,
    checkinBonusStart: row.boost.checkinBonusStart,
    checkinBonusCap: row.boost.checkinBonusCap,
    nextCheckinConsecutiveDay: nextDay,
    nextCheckinBonusPoints,
    checkedInToday,
    extraInviteCodes: row.boost.extraInviteCodes,
    activatedAt: row.boost.activatedAt.toISOString(),
    expiresAt: row.boost.expiresAt.toISOString(),
    codesGrantedAt: row.boost.codesGrantedAt?.toISOString() ?? null,
    notificationSentAt: row.boost.notificationSentAt?.toISOString() ?? null,
    history: history.map((h) => ({
      ...h,
      createdAt: h.createdAt.toISOString(),
    })),
  };
}

export interface ActivationAccountReport {
  requestedUsername: string;
  found: boolean;
  userId?: number;
  matchedUsername?: string | null;
  newlyActivated: boolean;
  codesAdded: string[];
  notificationDelivered: boolean;
  activatedAt?: string;
  expiresAt?: string;
}

/**
 * Idempotently activate the configured Team Member Boost campaign for the specified
 * usernames. Safe to call on server startup or retries:
 * - Never creates missing accounts or modifies unrelated accounts.
 * - Grants the 5 additional invite codes exactly once per account, preserving existing codes.
 * - Sends the activation notification exactly once per account after backend confirmation.
 * - Records full audit history in `team_member_boost_events`.
 */
export async function activateConfiguredTeamBoosts(options?: {
  usernames?: readonly string[];
  campaignKey?: string;
  expiresAt?: Date;
  now?: Date;
}): Promise<ActivationAccountReport[]> {
  const usernames = options?.usernames ?? TEAM_BOOST_TARGET_USERNAMES;
  const campaignKey = options?.campaignKey ?? TEAM_BOOST_CAMPAIGN_KEY;
  const expiresAt = options?.expiresAt ?? TEAM_BOOST_EXPIRES_AT;
  const now = options?.now ?? new Date();

  // Do not newly activate after campaign expiration.
  if (now.getTime() > expiresAt.getTime()) {
    return [];
  }

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(90421, 1)`);
    const report: ActivationAccountReport[] = [];

    for (const requestedUsername of usernames) {
      const normalized = requestedUsername.trim().toLowerCase();
      const [user] = await tx
        .select({ id: usersTable.id, username: usersTable.username })
        .from(usersTable)
        .where(sql`lower(trim(${usersTable.username})) = ${normalized}`);

      if (!user) {
        report.push({
          requestedUsername,
          found: false,
          newlyActivated: false,
          codesAdded: [],
          notificationDelivered: false,
        });
        continue;
      }

      // Lock user row to serialize with concurrent reward/invite operations.
      await tx.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, user.id)).for("update");

      let [boost] = await tx
        .select()
        .from(teamMemberBoostsTable)
        .where(eq(teamMemberBoostsTable.userId, user.id))
        .for("update");

      let newlyActivated = false;
      if (!boost) {
        [boost] = await tx
          .insert(teamMemberBoostsTable)
          .values({
            userId: user.id,
            campaignKey,
            active: true,
            invitationRewardPoints: TEAM_BOOST_DEFAULTS.invitationRewardPoints,
            accountWideBonusPercent: TEAM_BOOST_DEFAULTS.accountWideBonusPercent,
            checkinBonusStart: TEAM_BOOST_DEFAULTS.checkinBonusStart,
            checkinBonusCap: TEAM_BOOST_DEFAULTS.checkinBonusCap,
            extraInviteCodes: TEAM_BOOST_DEFAULTS.extraInviteCodes,
            activatedAt: now,
            expiresAt,
          })
          .returning();
        newlyActivated = true;

        await tx
          .insert(teamMemberBoostEventsTable)
          .values({
            userId: user.id,
            campaignKey,
            eventType: "activated",
            source: "campaign",
            sourceRef: campaignKey,
            basePoints: 0,
            bonusPoints: 0,
            totalPoints: 0,
            metadata: {
              requestedUsername,
              matchedUsername: user.username,
              invitationRewardPoints: boost.invitationRewardPoints,
              accountWideBonusPercent: boost.accountWideBonusPercent,
              checkinBonusStart: boost.checkinBonusStart,
              checkinBonusCap: boost.checkinBonusCap,
              extraInviteCodes: boost.extraInviteCodes,
              expiresAt: expiresAt.toISOString(),
            },
          })
          .onConflictDoNothing();
      }

      const codesAdded: string[] = [];
      if (!boost.codesGrantedAt && boost.extraInviteCodes > 0) {
        const newCodes = Array.from({ length: boost.extraInviteCodes }, () => nanoid(10).toUpperCase());
        await tx.insert(inviteCodesTable).values(
          newCodes.map((code) => ({
            code,
            ownerId: user.id,
          })),
        );
        codesAdded.push(...newCodes);
        [boost] = await tx
          .update(teamMemberBoostsTable)
          .set({ codesGrantedAt: now })
          .where(eq(teamMemberBoostsTable.id, boost.id))
          .returning();

        await tx
          .insert(teamMemberBoostEventsTable)
          .values({
            userId: user.id,
            campaignKey: boost.campaignKey,
            eventType: "codes_granted",
            source: "campaign",
            sourceRef: boost.campaignKey,
            basePoints: 0,
            bonusPoints: 0,
            totalPoints: 0,
            metadata: {
              count: newCodes.length,
              codes: newCodes,
            },
          })
          .onConflictDoNothing();
      }

      let notificationDelivered = false;
      if (!boost.notificationSentAt) {
        await tx.insert(notificationsTable).values({
          userId: user.id,
          type: "system",
          title: TEAM_BOOST_NOTIFICATION_TITLE,
          body: TEAM_BOOST_NOTIFICATION_BODY,
          resourceType: "team_boost",
          read: false,
        });
        [boost] = await tx
          .update(teamMemberBoostsTable)
          .set({ notificationSentAt: now })
          .where(eq(teamMemberBoostsTable.id, boost.id))
          .returning();
        notificationDelivered = true;

        await tx
          .insert(teamMemberBoostEventsTable)
          .values({
            userId: user.id,
            campaignKey: boost.campaignKey,
            eventType: "notification_sent",
            source: "campaign",
            sourceRef: boost.campaignKey,
            basePoints: 0,
            bonusPoints: 0,
            totalPoints: 0,
            metadata: {
              title: TEAM_BOOST_NOTIFICATION_TITLE,
            },
          })
          .onConflictDoNothing();
      }

      report.push({
        requestedUsername,
        found: true,
        userId: user.id,
        matchedUsername: user.username,
        newlyActivated,
        codesAdded,
        notificationDelivered,
        activatedAt: boost.activatedAt.toISOString(),
        expiresAt: boost.expiresAt.toISOString(),
      });
    }

    const activatedCount = report.filter((r) => r.newlyActivated).length;
    if (activatedCount > 0) {
      logger.info({ activatedCount, campaignKey }, "Team Member Boost activation completed");
    }

    return report;
  });
}

let configuredCampaignSynced = false;
let configuredCampaignPromise: Promise<void> | null = null;

/**
 * Memoized, retry-safe guard ensuring the configured Team Member Boost campaign
 * is activated at least once per server lifecycle even if cold-start DB connections
 * fail at boot. Safe to call from startup maintenance and request handlers.
 */
export async function ensureConfiguredTeamBoostsActivated(): Promise<void> {
  if (configuredCampaignSynced || Date.now() > TEAM_BOOST_EXPIRES_AT.getTime()) {
    return;
  }
  if (!configuredCampaignPromise) {
    configuredCampaignPromise = activateConfiguredTeamBoosts()
      .then(() => {
        configuredCampaignSynced = true;
      })
      .catch((err) => {
        logger.error({ err }, "Team boost activation attempt failed; will retry");
      })
      .finally(() => {
        configuredCampaignPromise = null;
      });
  }
  await configuredCampaignPromise;
}

