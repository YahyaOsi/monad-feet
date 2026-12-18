import { foreignKey, pgTable, text, serial, timestamp, integer, boolean, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export const postsTable = pgTable("posts", {
  id: serial("id").primaryKey(),
  content: text("content").notNull(),
  imageUrl: text("image_url"),
  teaserText: text("teaser_text"),
  teaserImageUrl: text("teaser_image_url"),
  authorId: integer("author_id").notNull().references(() => usersTable.id),
  onChainTxHash: text("on_chain_tx_hash"),
  chainVerifiedAt: timestamp("chain_verified_at", { withTimezone: true }),
  isPaid: boolean("is_paid").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("posts_image_url_lookup_idx").on(table.imageUrl),
  index("posts_teaser_image_url_lookup_idx").on(table.teaserImageUrl),
]);

export const insertPostSchema = createInsertSchema(postsTable).omit({ id: true, createdAt: true });
export type InsertPost = z.infer<typeof insertPostSchema>;
export type Post = typeof postsTable.$inferSelect;

export const postDraftsTable = pgTable("post_drafts", {
  id: integer("id").primaryKey(),
  authorId: integer("author_id").notNull(),
  content: text("content").notNull(),
  imageUrl: text("image_url").notNull(),
  teaserText: text("teaser_text"),
  teaserImageUrl: text("teaser_image_url"),
  isPaid: boolean("is_paid").notNull().default(false),
  contentUri: text("content_uri").notNull(),
  submissionState: text("submission_state").notNull().default("unknown"),
  submissionVersion: integer("submission_version").notNull().default(0),
  submissionAttempt: text("submission_attempt"),
  submittedTxHash: text("submitted_tx_hash"),
  dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ name: "post_drafts_author_id_fkey", columns: [table.authorId], foreignColumns: [usersTable.id] }),
]);

export const postLikesTable = pgTable("post_likes", {
  id: serial("id").primaryKey(),
  postId: integer("post_id").notNull().references(() => postsTable.id),
  userId: integer("user_id").notNull().references(() => usersTable.id),
  onChainTxHash: text("on_chain_tx_hash"),
  chainVerifiedAt: timestamp("chain_verified_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const commentsTable = pgTable("comments", {
  id: serial("id").primaryKey(),
  postId: integer("post_id").notNull().references(() => postsTable.id),
  authorId: integer("author_id").notNull().references(() => usersTable.id),
  content: text("content").notNull(),
  parentCommentId: integer("parent_comment_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  foreignKey({ name: "comments_parent_comment_id_fkey", columns: [table.parentCommentId], foreignColumns: [table.id] }).onDelete("set null"),
]);

export const insertCommentSchema = createInsertSchema(commentsTable).omit({ id: true, createdAt: true });
export type InsertComment = z.infer<typeof insertCommentSchema>;
export type Comment = typeof commentsTable.$inferSelect;

export const privatePostsTable = pgTable("private_posts", {
  id: serial("id").primaryKey(),
  content: text("content").notNull(),
  imageUrl: text("image_url"),
  creatorId: integer("creator_id").notNull().references(() => usersTable.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("private_posts_image_url_lookup_idx").on(table.imageUrl)]);

export const insertPrivatePostSchema = createInsertSchema(privatePostsTable).omit({ id: true, createdAt: true });
export type InsertPrivatePost = z.infer<typeof insertPrivatePostSchema>;
export type PrivatePost = typeof privatePostsTable.$inferSelect;
