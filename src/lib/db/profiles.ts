import "server-only";

import { eq } from "drizzle-orm";

import { db } from "@/lib/db";
import type { Profile } from "@/types";
import { profiles, type Profile as DbProfile } from "./schema";

type ProfileRow = Omit<DbProfile, "email" | "createdAt">;

function mapProfile(row: ProfileRow): Profile {
  return {
    id: row.id,
    user_id: row.userId,
    username: row.username,
    display_name: row.displayName,
    bio: row.bio,
    theme: row.theme,
    avatar_url: row.avatarUrl,
    show_social_icons: row.showSocialIcons,
  };
}

export async function getPublicProfileByUsername(
  username: string,
): Promise<Profile | null> {
  const [profile] = await db
    .select({
      id: profiles.id,
      userId: profiles.userId,
      username: profiles.username,
      displayName: profiles.displayName,
      bio: profiles.bio,
      avatarUrl: profiles.avatarUrl,
      theme: profiles.theme,
      showSocialIcons: profiles.showSocialIcons,
    })
    .from(profiles)
    .where(eq(profiles.username, username))
    .limit(1);

  return profile ? mapProfile(profile) : null;
}

export async function getProfileBySupabaseUserId(
  userId: string,
): Promise<Profile | null> {
  const [profile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .limit(1);

  if (!profile) return null;
  if (profile.userId !== userId) {
    throw new Error("Profile ownership mismatch");
  }

  return mapProfile(profile);
}
