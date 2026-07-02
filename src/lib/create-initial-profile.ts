import "server-only";

import { db } from "@/lib/db";
import { isReserved, normalizeUsername } from "@/lib/username";
import type { Profile } from "@/types";
import { profiles, type Profile as DbProfile } from "./db/schema";

export type InsertProfileForNewUserResult =
  | { ok: true; profile: Profile }
  | {
      ok: false;
      error: "invalid" | "reserved" | "taken" | "account_exists" | "unknown";
      message?: string;
    };

type PostgresErrorLike = {
  code?: unknown;
  constraint?: unknown;
  constraint_name?: unknown;
  detail?: unknown;
  message?: unknown;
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

function normalizeEmail(email: string | null | undefined): string | null {
  const normalized = email?.trim().toLowerCase();
  return normalized?.includes("@") ? normalized : null;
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

  const normalizedEmail = normalizeEmail(email);
  const localFromEmail = normalizedEmail
    ? normalizedEmail.split("@")[0]?.trim()
    : null;
  const display_name = localFromEmail || normalized;

  try {
    const [profile] = await db
      .insert(profiles)
      .values({
        userId,
        email: normalizedEmail,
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
    const uniqueViolationTarget = getUniqueViolationTarget(error);
    if (uniqueViolationTarget === "username") {
      return { ok: false, error: "taken" };
    }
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
