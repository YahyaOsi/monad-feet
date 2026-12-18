import {
  pgTable,
  serial,
  integer,
  text,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

/**
 * Configurable, account-specific Team Member Boost configuration.
 * Server-side expiration (`now <= expiresAt`) is always enforced before applying any boost.
 */
export const teamMemberBoostsTable = pgTable(
  "team_member_boosts",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id)
      .unique(),
    campaignKey: text("campaign_key").notNull(),
    active: boolean("active").notNull().default(true),
    invitationRewardPoints: integer("invitation_reward_points").notNull().default(5000),
    accountWideBonusPercent: integer("account_wide_bonus_percent").notNull().default(150),
    checkinBonusStart: integer("checkin_bonus_start").notNull().default(100),
    checkinBonusCap: integer("checkin_bonus_cap").notNull().default(1000),
    extraInviteCodes: integer("extra_invite_codes").notNull().default(5),
    activatedAt: timestamp("activated_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    codesGrantedAt: timestamp("codes_granted_at", { withTimezone: true }),
    notificationSentAt: timestamp("notification_sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("team_member_boosts_active_expires_idx").on(table.active, table.expiresAt),
  ],
);

export const insertTeamMemberBoostSchema = createInsertSchema(teamMemberBoostsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertTeamMemberBoost = z.infer<typeof insertTeamMemberBoostSchema>;
export type TeamMemberBoost = typeof teamMemberBoostsTable.$inferSelect;

/**
 * Immutable audit trail for Team Member Boost activations, granted codes,
 * notifications, and per-reward base/bonus point breakdowns.
 */
export const teamMemberBoostEventsTable = pgTable(
  "team_member_boost_events",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id),
    campaignKey: text("campaign_key").notNull(),
    eventType: text("event_type").notNull(), // 'activated' | 'codes_granted' | 'notification_sent' | 'reward_applied'
    source: text("source").notNull(), // e.g. 'campaign', 'checkin', 'referral', 'daily-bonus', 'x-task', 'game', 'milestone', 'like-streak'
    sourceRef: text("source_ref").notNull(),
    basePoints: integer("base_points").notNull().default(0),
    bonusPoints: integer("bonus_points").notNull().default(0),
    totalPoints: integer("total_points").notNull().default(0),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("team_member_boost_events_idempotency_unique").on(
      table.userId,
      table.eventType,
      table.source,
      table.sourceRef,
    ),
    index("team_member_boost_events_user_created_idx").on(table.userId, table.createdAt),
  ],
);

export const insertTeamMemberBoostEventSchema = createInsertSchema(teamMemberBoostEventsTable).omit({
  id: true,
  createdAt: true,
});
export type InsertTeamMemberBoostEvent = z.infer<typeof insertTeamMemberBoostEventSchema>;
export type TeamMemberBoostEvent = typeof teamMemberBoostEventsTable.$inferSelect;
