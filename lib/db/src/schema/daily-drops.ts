import { foreignKey, pgTable, text, integer, timestamp, boolean, primaryKey } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";
import { postsTable } from "./posts";

// Only the workspace operator schedules features; no public scheduling endpoint.
export const dailyDropsTable = pgTable("daily_drops", {
  dayKey: text("day_key").primaryKey(),
  postId: integer("post_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ name: "daily_drops_post_id_fkey", columns: [table.postId], foreignColumns: [postsTable.id] }),
]);

// Attribution is captured only during a validated completion, never inferred
// from a historical generic reward claim or today's changing selection.
export const dailyDropCompletionsTable = pgTable("daily_drop_completions", {
  userId: integer("user_id").notNull(),
  dayKey: text("day_key").notNull(),
  postId: integer("post_id").notNull(),
  creatorId: integer("creator_id").notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ name: "daily_drop_completions_pkey", columns: [table.userId, table.dayKey] }),
  foreignKey({ name: "daily_drop_completions_user_id_fkey", columns: [table.userId], foreignColumns: [usersTable.id] }),
  foreignKey({ name: "daily_drop_completions_post_id_fkey", columns: [table.postId], foreignColumns: [postsTable.id] }),
  foreignKey({ name: "daily_drop_completions_creator_id_fkey", columns: [table.creatorId], foreignColumns: [usersTable.id] }),
]);

export const insertDailyDropCompletionSchema = createInsertSchema(dailyDropCompletionsTable).omit({ completedAt: true });
export type DailyDropCompletion = typeof dailyDropCompletionsTable.$inferSelect;

export const streakShieldsTable = pgTable("streak_shields", {
  userId: integer("user_id").primaryKey(),
  actualDays: integer("actual_days").notNull().default(0),
  protectedStreak: integer("protected_streak").notNull().default(0),
  longestProtectedStreak: integer("longest_protected_streak").notNull().default(0),
  available: boolean("available").notNull().default(false),
  progress: integer("progress").notNull().default(0),
  shieldedDays: text("shielded_days").array().notNull().default([]),
  lastActualDay: text("last_actual_day"),
}, (table) => [
  foreignKey({ name: "streak_shields_user_id_fkey", columns: [table.userId], foreignColumns: [usersTable.id] }),
]);

export const insertDailyDropSchema = createInsertSchema(dailyDropsTable).omit({ createdAt: true });
export type InsertDailyDrop = z.infer<typeof insertDailyDropSchema>;
export type DailyDrop = typeof dailyDropsTable.$inferSelect;
export const insertStreakShieldSchema = createInsertSchema(streakShieldsTable);
export type InsertStreakShield = z.infer<typeof insertStreakShieldSchema>;
export type StreakShield = typeof streakShieldsTable.$inferSelect;
