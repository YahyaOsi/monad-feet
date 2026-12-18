import { pgTable, serial, timestamp, text, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

// Workspace operator audit only. No web route exposes or finalizes this data.
export const mintAllowlistReviewsTable = pgTable("mint_allowlist_reviews", {
  id: serial("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  rulesVersion: text("rules_version").notNull(),
  operatorNote: text("operator_note").notNull(),
  candidates: jsonb("candidates").notNull(),
});
export const insertMintAllowlistReviewSchema = createInsertSchema(mintAllowlistReviewsTable).omit({ id: true, createdAt: true });
export type MintAllowlistReview = typeof mintAllowlistReviewsTable.$inferSelect;
