import { readFile } from "node:fs/promises";
import path from "node:path";

import "dotenv/config";
import { sql } from "drizzle-orm";

import { db, schema } from "../src/lib/db";

type ExportedProfile = {
  id: string;
  user_id: string;
  email: string;
  username: string;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  theme: string | null;
  created_at: string | null;
  show_social_icons: boolean;
};

type ExportedLink = {
  id: string;
  profile_id: string;
  title: string;
  url: string | null;
  order_index: number;
  enabled: boolean | null;
  click_count: number | null;
  created_at: string | null;
  subtitle: string | null;
  kind: "link" | "section";
};

const dataDir = path.join(process.cwd(), ".migration-data");

// Historical one-off migration helper from the Supabase-to-Neon cutover.
// Not used by app runtime or CI.

function parseTimestamp(value: string | null, label: string): Date {
  if (!value) {
    throw new Error(`${label} is missing created_at`);
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw new Error(`${label} has invalid created_at: ${value}`);
  }

  return date;
}

async function readJsonFile<T>(filename: string): Promise<T> {
  const filePath = path.join(dataDir, filename);
  const contents = await readFile(filePath, "utf8");
  return JSON.parse(contents) as T;
}

async function main() {
  const [profiles, links] = await Promise.all([
    readJsonFile<ExportedProfile[]>("profiles.json"),
    readJsonFile<ExportedLink[]>("links.json"),
  ]);

  const profileIds = new Set(profiles.map((profile) => profile.id));
  const missingEmails = profiles.filter((profile) => !profile.email);

  if (missingEmails.length > 0) {
    throw new Error(
      `Profiles missing email: ${missingEmails.map((profile) => profile.id).join(", ")}`,
    );
  }

  const orphanLinks = links.filter((link) => !profileIds.has(link.profile_id));

  if (orphanLinks.length > 0) {
    throw new Error(
      `Links with profile_id not present in exported profiles: ${orphanLinks
        .map((link) => link.id)
        .join(", ")}`,
    );
  }

  if (profiles.length > 0) {
    await db
      .insert(schema.profiles)
      .values(
        profiles.map((profile) => ({
          id: profile.id,
          userId: profile.user_id,
          email: profile.email,
          username: profile.username,
          displayName: profile.display_name,
          bio: profile.bio,
          avatarUrl: profile.avatar_url,
          theme: profile.theme ?? "default",
          createdAt: parseTimestamp(profile.created_at, `Profile ${profile.id}`),
          showSocialIcons: profile.show_social_icons,
        })),
      )
      .onConflictDoUpdate({
        target: schema.profiles.id,
        set: {
          userId: sql`excluded.user_id`,
          email: sql`excluded.email`,
          username: sql`excluded.username`,
          displayName: sql`excluded.display_name`,
          bio: sql`excluded.bio`,
          avatarUrl: sql`excluded.avatar_url`,
          theme: sql`excluded.theme`,
          createdAt: sql`excluded.created_at`,
          showSocialIcons: sql`excluded.show_social_icons`,
        },
      });
  }

  if (links.length > 0) {
    await db
      .insert(schema.links)
      .values(
        links.map((link) => ({
          id: link.id,
          profileId: link.profile_id,
          title: link.title,
          url: link.url,
          orderIndex: link.order_index,
          enabled: link.enabled ?? true,
          clickCount: link.click_count ?? 0,
          createdAt: parseTimestamp(link.created_at, `Link ${link.id}`),
          subtitle: link.subtitle,
          kind: link.kind,
        })),
      )
      .onConflictDoUpdate({
        target: schema.links.id,
        set: {
          profileId: sql`excluded.profile_id`,
          title: sql`excluded.title`,
          url: sql`excluded.url`,
          orderIndex: sql`excluded.order_index`,
          enabled: sql`excluded.enabled`,
          clickCount: sql`excluded.click_count`,
          createdAt: sql`excluded.created_at`,
          subtitle: sql`excluded.subtitle`,
          kind: sql`excluded.kind`,
        },
      });
  }

  console.log(`Imported ${profiles.length} profiles into Neon`);
  console.log(`Imported ${links.length} links into Neon`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
