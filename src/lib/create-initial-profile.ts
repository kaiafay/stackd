import "server-only";

import { db } from "@/lib/db";
import { isReserved, normalizeUsername } from "@/lib/username";
import type { Profile } from "@/types";
import { profiles, type Profile as DbProfile } from "./db/schema";

export type InsertProfileForNewUserResult =
  | { ok: true; profile: Profile }
  | {
      ok: false;
      error: "invalid" | "reserved" | "taken" | "unknown";
      message?: string;
    };

function mapProfile(row: DbProfile): Profile {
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

/**
 * Inserts a first-time profile for the signed-in user. Does not silently
 * change the username on unique violations — callers should show "taken."
 */
export async function insertProfileForNewUser({
  userId,
  username,
  email,
}: {
    userId: string;
    username: string;
    email?: string | null;
}): Promise<InsertProfileForNewUserResult> {
  const normalized = normalizeUsername(username);
  if (!normalized) {
    return { ok: false, error: "invalid" };
  }
  if (isReserved(normalized)) {
    return { ok: false, error: "reserved" };
  }

  const localFromEmail = email?.includes("@")
    ? email.split("@")[0]?.trim()
    : null;
  const display_name = localFromEmail || normalized;

  try {
    const [profile] = await db
      .insert(profiles)
      .values({
        userId,
        email: email ?? null,
        username: normalized,
        displayName: display_name,
        bio: null,
        theme: "default",
        avatarUrl: null,
        showSocialIcons: false,
      })
      .returning();

    if (!profile) {
      return { ok: false, error: "unknown" };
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
