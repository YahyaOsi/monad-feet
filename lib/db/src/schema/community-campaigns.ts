import { pgTable, serial, text, integer, timestamp, jsonb, uniqueIndex } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

/**
 * Audit trail and idempotency ledger for one-time community reward campaigns.
 * Guarantees each eligible user is credited and notified at most once per campaign,
 * and allows safe resumption if distribution is interrupted.
 */
export const communityCampaignDistributionsTable = pgTable(
  "community_campaign_distributions",
  {
    id: serial("id").primaryKey(),
    campaignKey: text("campaign_key").notNull(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id),
    usernameSnapshot: text("username_snapshot"),
    publicPostCount: integer("public_post_count").notNull().default(0),
    exclusivePostCount: integer("exclusive_post_count").notNull().default(0),
    totalPostCount: integer("total_post_count").notNull().default(0),
    milestoneBonusPoints: integer("milestone_bonus_points").notNull().default(0),
    additionalPublicPoints: integer("additional_public_points").notNull().default(0),
    additionalExclusivePoints: integer("additional_exclusive_points").notNull().default(0),
    contentRewardPoints: integer("content_reward_points").notNull().default(0),
    invitedFriendsCount: integer("invited_friends_count").notNull().default(0),
    invitationRewardPoints: integer("invitation_reward_points").notNull().default(0),
    totalRewardPoints: integer("total_reward_points").notNull().default(0),
    creditedAt: timestamp("credited_at", { withTimezone: true }),
    notificationSentAt: timestamp("notification_sent_at", { withTimezone: true }),
    auditPayload: jsonb("audit_payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("community_campaign_distributions_campaign_user_unique").on(
      table.campaignKey,
      table.userId,
    ),
  ],
);

export type CommunityCampaignDistribution = typeof communityCampaignDistributionsTable.$inferSelect;
export type InsertCommunityCampaignDistribution = typeof communityCampaignDistributionsTable.$inferInsert;
