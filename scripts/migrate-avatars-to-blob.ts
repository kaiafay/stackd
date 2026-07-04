import "dotenv/config";

import { put } from "@vercel/blob";
import { eq, isNotNull } from "drizzle-orm";

import { db, schema } from "../src/lib/db";

// Historical one-off migration helper from the Supabase Storage to Vercel Blob
// cutover. Not used by app runtime or CI.

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIME_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

type AllowedMimeType = keyof typeof ALLOWED_MIME_EXTENSIONS;
type ProfileWithAvatar = {
  id: string;
  userId: string;
  username: string;
  avatarUrl: string | null;
};

type MigrationStats = {
  migrated: number;
  skipped: number;
  failed: number;
};

class SourceFetchError extends Error {}

const dryRun = process.argv.includes("--dry-run");

function isBlobAvatarUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.endsWith(".blob.vercel-storage.com") &&
      parsed.pathname.startsWith("/avatars/")
    );
  } catch {
    return false;
  }
}

function isSupabaseAvatarUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.pathname.includes("/storage/v1/object/public/avatars/")
    );
  } catch {
    return false;
  }
}

function getSafeAvatarUserId(userId: string): string {
  return userId.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function contentTypeToExtension(contentType: string | null): string | null {
  if (!contentType) return null;
  return ALLOWED_MIME_EXTENSIONS[contentType.split(";")[0]?.trim() as AllowedMimeType] ?? null;
}

async function fetchWithRetry(url: string): Promise<Response> {
  try {
    return await fetch(url);
  } catch (error) {
    console.warn(
      `  fetch failed, retrying once: ${error instanceof Error ? error.message : error}`,
    );
    try {
      return await fetch(url);
    } catch (retryError) {
      throw new SourceFetchError(
        retryError instanceof Error ? retryError.message : String(retryError),
      );
    }
  }
}

async function readLimitedBytes(response: Response): Promise<Uint8Array | null> {
  const contentLength = response.headers.get("content-length");
  if (contentLength && Number(contentLength) > MAX_AVATAR_BYTES) {
    return null;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const buffer = await response.arrayBuffer();
    return buffer.byteLength > MAX_AVATAR_BYTES ? null : new Uint8Array(buffer);
  }

  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    total += value.byteLength;
    if (total > MAX_AVATAR_BYTES) {
      await reader.cancel();
      return null;
    }

    chunks.push(value);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return bytes;
}

async function migrateProfileAvatar(
  profile: ProfileWithAvatar,
): Promise<"migrated" | "skipped" | "failed"> {
  const avatarUrl = profile.avatarUrl;
  if (!avatarUrl) {
    console.log(`skip ${profile.username}: no avatar`);
    return "skipped";
  }

  if (isBlobAvatarUrl(avatarUrl)) {
    console.log(`skip ${profile.username}: already Blob`);
    return "skipped";
  }

  if (!isSupabaseAvatarUrl(avatarUrl)) {
    console.log(`skip ${profile.username}: not a Supabase avatar URL`);
    return "skipped";
  }

  try {
    const response = await fetchWithRetry(avatarUrl);
    if (!response.ok) {
      console.log(`skip ${profile.username}: source returned ${response.status}`);
      return "skipped";
    }

    const contentType = response.headers.get("content-type");
    const extension = contentTypeToExtension(contentType);
    if (!extension) {
      console.log(`skip ${profile.username}: unsupported content type ${contentType ?? "unknown"}`);
      return "skipped";
    }

    const bytes = await readLimitedBytes(response);
    if (!bytes) {
      console.log(`skip ${profile.username}: avatar exceeds 2 MB`);
      return "skipped";
    }

    if (dryRun) {
      console.log(`dry-run ${profile.username}: would upload ${bytes.byteLength} bytes`);
      return "skipped";
    }

    const arrayBuffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(arrayBuffer).set(bytes);
    const blob = new Blob([arrayBuffer], {
      type: contentType?.split(";")[0]?.trim(),
    });
    const pathname = `avatars/${getSafeAvatarUserId(profile.userId)}/migrated-${profile.id}.${extension}`;
    const result = await put(pathname, blob, {
      access: "public",
      addRandomSuffix: true,
      contentType: blob.type,
    });

    await db
      .update(schema.profiles)
      .set({ avatarUrl: result.url })
      .where(eq(schema.profiles.id, profile.id));

    console.log(`migrated ${profile.username}: ${result.url}`);
    return "migrated";
  } catch (error) {
    if (error instanceof SourceFetchError) {
      console.log(`skip ${profile.username}: source unreachable after retry: ${error.message}`);
      return "skipped";
    }

    console.log(
      `fail ${profile.username}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return "failed";
  }
}

async function main() {
  if (!dryRun && !process.env.BLOB_READ_WRITE_TOKEN) {
    throw new Error("BLOB_READ_WRITE_TOKEN is required unless --dry-run is used");
  }

  const profiles = await db
    .select({
      id: schema.profiles.id,
      userId: schema.profiles.userId,
      username: schema.profiles.username,
      avatarUrl: schema.profiles.avatarUrl,
    })
    .from(schema.profiles)
    .where(isNotNull(schema.profiles.avatarUrl));

  const stats: MigrationStats = { migrated: 0, skipped: 0, failed: 0 };

  for (const profile of profiles) {
    const result = await migrateProfileAvatar(profile);
    stats[result] += 1;
  }

  console.log(
    `Avatar migration complete: ${stats.migrated} migrated, ${stats.skipped} skipped, ${stats.failed} failed`,
  );

  if (stats.failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
