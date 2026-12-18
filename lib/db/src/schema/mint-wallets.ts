import { pgTable, integer, text, timestamp, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { usersTable } from "./users";

// One insert per member. There is deliberately no application update/delete path.
export const mintWalletSubmissionsTable = pgTable("mint_wallet_submissions", {
  userId: integer("user_id").primaryKey().references(() => usersTable.id),
  walletAddress: text("wallet_address").notNull(),
  rulesVersion: text("rules_version").notNull(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  check("mint_wallet_address_valid", sql`${table.walletAddress} ~ '^0x[0-9a-f]{40}$' AND ${table.walletAddress} <> '0x0000000000000000000000000000000000000000'`),
]);

export const insertMintWalletSubmissionSchema = createInsertSchema(mintWalletSubmissionsTable).omit({ submittedAt: true });
export type MintWalletSubmission = typeof mintWalletSubmissionsTable.$inferSelect;
