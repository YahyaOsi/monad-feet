import { pgTable, serial, timestamp, integer, boolean, text, numeric, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export const streaksTable = pgTable("streaks", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id).unique(),
  currentStreak: integer("current_streak").notNull().default(0),
  longestStreak: integer("longest_streak").notNull().default(0),
  totalPoints: numeric("total_points", { precision: 14, scale: 1, mode: "number" }).notNull().default(0),
  lastCheckin: timestamp("last_checkin", { withTimezone: true }),
  extraInviteEarned: boolean("extra_invite_earned").notNull().default(false),
  consecutiveLikeDays: integer("consecutive_like_days").notNull().default(0),
  lastLikeDate: timestamp("last_like_date", { withTimezone: true }),
  lastCheckinTxHash: text("last_checkin_tx_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertStreakSchema = createInsertSchema(streaksTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertStreak = z.infer<typeof insertStreakSchema>;
export type Streak = typeof streaksTable.$inferSelect;

/** Immutable dated history of app point awards. Older lifetime balances are not inferred here. */
export const pointAwardsTable = pgTable("point_awards", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id),
  source: text("source").notNull(),
  sourceRef: text("source_ref").notNull(),
  points: integer("points").notNull(),
  awardedAt: timestamp("awarded_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("point_awards_source_ref_unique").on(table.userId, table.source, table.sourceRef)]);

export const badgesTable = pgTable("badges", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id),
  badgeType: text("badge_type").notNull(),
  label: text("label").notNull(),
  description: text("description").notNull(),
  creatorId: integer("creator_id").references(() => usersTable.id),
  earnedAt: timestamp("earned_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertBadgeSchema = createInsertSchema(badgesTable).omit({ id: true, earnedAt: true });
export type InsertBadge = z.infer<typeof insertBadgeSchema>;
export type Badge = typeof badgesTable.$inferSelect;

/** "once" for lifetime tasks, YYYY-MM-DD UTC for daily tasks. */
export const rewardClaimsTable = pgTable("reward_claims", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id),
  task: text("task").notNull(),
  dayKey: text("day_key").notNull(),
  points: integer("points").notNull(),
  invites: integer("invites").notNull().default(0),
  claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("reward_claim_user_task_day").on(table.userId, table.task, table.dayKey)]);
