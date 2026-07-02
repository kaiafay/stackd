import "server-only";

import { eq, sql } from "drizzle-orm";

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

type PostgresErrorLike = {
  code?: unknown;
  constraint?: unknown;
  constraint_name?: unknown;
  detail?: unknown;
  message?: unknown;
};

function normalizeEmail(email: string | null | undefined): string | null {
  const normalized = email?.trim().toLowerCase();
  return normalized?.includes("@") ? normalized : null;
}

function getUniqueViolationTarget(error: unknown): "username" | "account" | null {
  if (!error || typeof error !== "object") return null;

  const pgError = error as PostgresErrorLike;
  if (pgError.code !== "23505") return null;

  const haystack = [
    pgError.constraint,
    pgError.constraint_name,
    pgError.detail,
    pgError.message,
  ]
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase();

  if (haystack.includes("username")) return "username";
  if (haystack.includes("email") || haystack.includes("user_id")) return "account";

  return null;
}

function isClerkUserId(userId: string): boolean {
  return userId.startsWith("user_");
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

export async function getProfileByUserId(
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

export async function getProfileBySupabaseUserId(
  userId: string,
): Promise<Profile | null> {
  return getProfileByUserId(userId);
}

export async function getProfileByEmail(
  email: string | null | undefined,
): Promise<Profile | null> {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;

  const [profile] = await db
    .select()
    .from(profiles)
    .where(sql`lower(${profiles.email}) = ${normalized}`)
    .limit(1);

  return profile ? mapProfile(profile) : null;
}

export type ClaimProfileByEmailResult =
  | { ok: true; profile: Profile; claimed: boolean }
  | {
      ok: false;
      error: "missing_email" | "not_found" | "conflict" | "account_exists" | "unknown";
      message?: string;
    };

export async function claimProfileByEmailForUserId({
  userId,
  email,
}: {
  userId: string;
  email: string | null | undefined;
}): Promise<ClaimProfileByEmailResult> {
  const normalized = normalizeEmail(email);
  if (!normalized) {
    return { ok: false, error: "missing_email" };
  }

  try {
    const [claimedProfile] = await db
      .update(profiles)
      .set({ userId })
      .where(
        sql`lower(${profiles.email}) = ${normalized} and left(${profiles.userId}, 5) <> 'user_'`,
      )
      .returning();

    if (claimedProfile) {
      return {
        ok: true,
        profile: mapProfile(claimedProfile),
        claimed: true,
      };
    }

    const existingProfile = await getProfileByEmail(normalized);
    if (!existingProfile) {
      return { ok: false, error: "not_found" };
    }

    if (existingProfile.user_id === userId) {
      return {
        ok: true,
        profile: existingProfile,
        claimed: false,
      };
    }

    if (isClerkUserId(existingProfile.user_id)) {
      return { ok: false, error: "conflict" };
    }

    return { ok: false, error: "conflict" };
  } catch (error) {
    const uniqueViolationTarget = getUniqueViolationTarget(error);
    if (uniqueViolationTarget === "account") {
      return { ok: false, error: "account_exists" };
    }

    return {
      ok: false,
      error: "unknown",
      message: error instanceof Error ? error.message : undefined,
    };
  }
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
  return updateProfileByUserId(userId, input);
}

export async function updateProfileByUserId(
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
    const profile = await getProfileByUserId(userId);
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
    if (getUniqueViolationTarget(error) === "username") {
      return { ok: false, error: "taken" };
    }
    return {
      ok: false,
      error: "unknown",
      message: error instanceof Error ? error.message : undefined,
    };
  }
}

export async function deleteProfileByUserId(userId: string): Promise<boolean> {
  const deleted = await db
    .delete(profiles)
    .where(eq(profiles.userId, userId))
    .returning({ id: profiles.id });

  return deleted.length > 0;
}
