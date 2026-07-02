import "server-only";

import { eq } from "drizzle-orm";

import { db } from "@/lib/db";
import { isReserved, normalizeUsername } from "@/lib/username";
import { isValidTheme } from "@/types";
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

export type UpdateProfileInput = {
  display_name?: string | null;
  bio?: string | null;
  theme?: string;
  show_social_icons?: boolean;
  username?: string;
  avatar_url?: string | null;
};

export type UpdateProfileResult =
  | { ok: true; profile: Profile }
  | {
      ok: false;
      error: "invalid" | "reserved" | "taken" | "not_found" | "unknown";
      message?: string;
    };

export async function updateProfileBySupabaseUserId(
  userId: string,
  input: UpdateProfileInput,
): Promise<UpdateProfileResult> {
  const updates: Partial<typeof profiles.$inferInsert> = {};

  if ("display_name" in input) {
    updates.displayName = input.display_name?.trim() || null;
  }
  if ("bio" in input) {
    updates.bio = input.bio?.trim() || null;
  }
  if ("avatar_url" in input) {
    updates.avatarUrl = input.avatar_url?.trim() || null;
  }
  if ("show_social_icons" in input) {
    if (typeof input.show_social_icons !== "boolean") {
      return { ok: false, error: "invalid" };
    }
    updates.showSocialIcons = input.show_social_icons;
  }
  if ("theme" in input) {
    if (!isValidTheme(input.theme)) {
      return { ok: false, error: "invalid" };
    }
    updates.theme = input.theme;
  }
  if ("username" in input) {
    const normalized = normalizeUsername(input.username ?? "");
    if (!normalized) {
      return { ok: false, error: "invalid" };
    }
    if (isReserved(normalized)) {
      return { ok: false, error: "reserved" };
    }
    updates.username = normalized;
  }

  if (Object.keys(updates).length === 0) {
    const profile = await getProfileBySupabaseUserId(userId);
    return profile ? { ok: true, profile } : { ok: false, error: "not_found" };
  }

  try {
    const [profile] = await db
      .update(profiles)
      .set(updates)
      .where(eq(profiles.userId, userId))
      .returning();

    if (!profile) {
      return { ok: false, error: "not_found" };
    }

    return { ok: true, profile: mapProfile(profile) };
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23505"
    ) {
      return { ok: false, error: "taken" };
    }
    return {
      ok: false,
      error: "unknown",
      message: error instanceof Error ? error.message : undefined,
    };
  }
}
