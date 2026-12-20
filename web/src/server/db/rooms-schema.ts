// Walk Partners rooms: who is in each room, the photos posted to it (the
// pictures themselves are in private Vercel Blob, under blob_pathname), and
// the comments (some carrying a marked-up copy of the photo, also in Blob),
// likes, star ratings and critique notes on them, and the room's group walk
// with each member's ticks. A room is deleted 30 days after its last
// activity, or when its host closes it; everything in it goes with it (on
// delete cascade), and its pictures are queued in blob_trash.

import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import type { Exif } from "@/lib/exif";
import type { CritiqueTag } from "@/lib/rooms/protocol";
import { user } from "./auth-schema";

export const rooms = pgTable("rooms", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  hostId: text("host_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  theme: text("theme").notNull().default(""),
  /** Goes up with every change, so a poll can ask "anything since N?" in one cheap query. */
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** The last photo, note or comment. The room closes 30 days after it. */
  lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("rooms_host_idx").on(table.hostId),
  index("rooms_last_activity_idx").on(table.lastActivityAt),
]);

export const roomMembers = pgTable("room_members", {
  roomId: text("room_id").notNull().references(() => rooms.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  /** Set when the host removes someone. They keep their posts and can't rejoin. */
  removedAt: timestamp("removed_at", { withTimezone: true }),
}, (table) => [
  primaryKey({ columns: [table.roomId, table.userId] }),
  index("room_members_user_idx").on(table.userId),
]);

export const roomPhotos = pgTable("room_photos", {
  id: text("id").primaryKey(),
  roomId: text("room_id").notNull().references(() => rooms.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  blobPathname: text("blob_pathname").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  bytes: integer("bytes").notNull(),
  note: text("note").notNull().default(""),
  exif: jsonb("exif").$type<Exif>(),
  themeId: text("theme_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("room_photos_room_idx").on(table.roomId, table.createdAt),
  index("room_photos_user_idx").on(table.userId, table.createdAt),
]);

export const roomComments = pgTable("room_comments", {
  id: text("id").primaryKey(),
  photoId: text("photo_id").notNull().references(() => roomPhotos.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  /** Empty when the comment is only a marked-up picture. */
  text: text("text").notNull(),
  /**
   * A marked-up copy of the photo (drawn on and/or cropped), posted as
   * feedback: its picture in Blob, and its size. Null for a text comment.
   * The photo itself is never changed.
   */
  imagePathname: text("image_pathname"),
  imageWidth: integer("image_width"),
  imageHeight: integer("image_height"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("room_comments_photo_idx").on(table.photoId)]);

/** One to five stars, at most one rating per person per photo. Changing it overwrites. */
export const roomRatings = pgTable("room_ratings", {
  photoId: text("photo_id").notNull().references(() => roomPhotos.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  stars: integer("stars").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.photoId, table.userId] }),
  index("room_ratings_user_idx").on(table.userId),
  check("room_ratings_stars_check", sql`${table.stars} between 1 and 5`),
]);

/** A heart on someone else's photo, at most one per person. */
export const roomLikes = pgTable("room_likes", {
  photoId: text("photo_id").notNull().references(() => roomPhotos.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.photoId, table.userId] }),
  index("room_likes_user_idx").on(table.userId),
]);

/** A heart on a comment: one per person per comment. */
export const roomCommentLikes = pgTable("room_comment_likes", {
  commentId: text("comment_id").notNull().references(() => roomComments.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.commentId, table.userId] }),
  index("room_comment_likes_user_idx").on(table.userId),
]);

/**
 * The room's group walk: one theme, one list of mini-challenges and one clock
 * for everyone who joins. A room has at most one; starting the next replaces
 * the last (and its ticks). Built-in challenges are stored as their English
 * text plus their place in the theme, so everyone reads them in their own
 * language. Joining stays open until the starter finishes or time is up.
 */
export const roomWalks = pgTable("room_walks", {
  id: text("id").primaryKey(),
  roomId: text("room_id").notNull().unique().references(() => rooms.id, { onDelete: "cascade" }),
  starterId: text("starter_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  themeId: text("theme_id").notNull(),
  title: text("title").notNull(),
  brief: text("brief").notNull().default(""),
  challenges: text("challenges").array().notNull(),
  /** Each challenge's place in a built-in theme's list; empty for a custom theme. */
  picks: integer("picks").array().notNull(),
  durationMin: integer("duration_min").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  /** Set when the starter finishes early: nobody else can join after that. */
  closedAt: timestamp("closed_at", { withTimezone: true }),
}, (table) => [index("room_walks_starter_idx").on(table.starterId)]);

/** Who joined a group walk, and which of its mini-challenges they've ticked. */
export const roomWalkTicks = pgTable("room_walk_ticks", {
  walkId: text("walk_id").notNull().references(() => roomWalks.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  /** In step with the walk's challenges. */
  done: boolean("done").array().notNull(),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.walkId, table.userId] }),
  index("room_walk_ticks_user_idx").on(table.userId),
]);

export const roomNotes = pgTable("room_notes", {
  id: text("id").primaryKey(),
  roomId: text("room_id").notNull().references(() => rooms.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  /** Canonical critique tags (#LowAngle), each person reads them in their own language. */
  tags: text("tags").array().$type<CritiqueTag[]>().notNull().default(sql`'{}'::text[]`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("room_notes_room_idx").on(table.roomId)]);

/**
 * Pictures waiting to be deleted from Blob. Deleting a room or a photo writes
 * its pathnames here in the same transaction, so a failed Blob call is retried
 * later (by the daily cleanup) instead of leaving a picture behind forever.
 */
export const blobTrash = pgTable("blob_trash", {
  pathname: text("pathname").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Uploads per calendar month ("2026-10"). Vercel's Hobby plan locks the Blob
 * store for 30 days if the month's upload allowance runs out, so uploads stop
 * a little short of it instead.
 */
export const blobUsage = pgTable("blob_usage", {
  month: text("month").primaryKey(),
  puts: integer("puts").notNull().default(0),
});
