import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const profiles = pgTable(
  "profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull().unique(),
    email: text("email").unique(),
    username: text("username").notNull().unique(),
    displayName: text("display_name"),
    bio: text("bio"),
    avatarUrl: text("avatar_url"),
    theme: text("theme").notNull().default("default"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    showSocialIcons: boolean("show_social_icons").notNull().default(false),
  },
  (table) => [
    check(
      "username_not_reserved",
      sql`${table.username} <> ALL (ARRAY['login', 'logout', 'dashboard', 'api', 'auth', 'admin', 'settings', 'profile', '404', '_not-found']::text[])`,
    ),
  ],
);

export const links = pgTable(
  "links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    url: text("url"),
    orderIndex: integer("order_index").notNull().default(0),
    enabled: boolean("enabled").notNull().default(true),
    clickCount: integer("click_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    subtitle: text("subtitle"),
    kind: text("kind").notNull().default("link"),
    previewEnabled: boolean("preview_enabled").notNull().default(false),
    previewTitle: text("preview_title"),
    previewDescription: text("preview_description"),
    previewImageUrl: text("preview_image_url"),
    previewStatus: text("preview_status"),
    previewFetchedAt: timestamp("preview_fetched_at", { withTimezone: true }),
  },
  (table) => [
    check("links_kind_check", sql`${table.kind} IN ('link', 'section')`),
    check(
      "links_preview_status_check",
      sql`${table.previewStatus} IS NULL OR ${table.previewStatus} IN ('pending', 'success', 'failed', 'no_data')`,
    ),
    index("idx_links_profile_id").on(table.profileId),
  ],
);

export type Profile = typeof profiles.$inferSelect;
export type NewProfile = typeof profiles.$inferInsert;
export type Link = typeof links.$inferSelect;
export type NewLink = typeof links.$inferInsert;
