// What people do in the app, for telling which screens and tools get used.
// Most of PhotoEYE keeps its data on the phone, so the app reports small,
// named events here instead: "analysis.overlay" with "thirds", never a photo,
// a note or a place. They go when the person deletes their account, too.

import { bigint, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth-schema";

export const usageEvents = pgTable("usage_events", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  /** What happened, as screen.thing: "view", "walk.start", "analysis.overlay". */
  name: text("name").notNull(),
  /** Which one, when the name alone doesn't say: a screen, a tool, a mode. */
  detail: text("detail"),
  /** When it happened on the phone, which may be long before it was sent. */
  at: timestamp("at", { withTimezone: true }).notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("usage_events_user_at_idx").on(table.userId, table.at),
  index("usage_events_name_at_idx").on(table.name, table.at),
]);
