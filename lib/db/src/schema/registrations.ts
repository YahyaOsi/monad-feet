import { foreignKey, pgTable, integer, text, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

// This table is written only after the server has independently checked the
// Monad registration receipt. Legacy client-supplied hashes do NOT grant access.
export const verifiedRegistrationsTable = pgTable("verified_registrations", {
  userId: integer("user_id").primaryKey(),
  txHash: text("tx_hash").notNull().unique("verified_registrations_tx_hash_key"),
  verifiedAt: timestamp("verified_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ name: "verified_registrations_user_id_fkey", columns: [table.userId], foreignColumns: [usersTable.id] }),
]);