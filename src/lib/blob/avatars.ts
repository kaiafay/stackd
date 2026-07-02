import "server-only";

import { del, put, type PutBlobResult } from "@vercel/blob";

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

export const AVATAR_MIME_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

export type AvatarMimeType = keyof typeof AVATAR_MIME_EXTENSIONS;

export type AvatarValidationResult =
  | { ok: true; extension: (typeof AVATAR_MIME_EXTENSIONS)[AvatarMimeType] }
  | { ok: false; error: "empty" | "too_large" | "unsupported_type" };

export function validateAvatarFile(file: File): AvatarValidationResult {
  if (file.size <= 0) {
    return { ok: false, error: "empty" };
  }

  if (file.size > MAX_AVATAR_BYTES) {
    return { ok: false, error: "too_large" };
  }

  const extension = AVATAR_MIME_EXTENSIONS[file.type as AvatarMimeType];
  if (!extension) {
    return { ok: false, error: "unsupported_type" };
  }

  return { ok: true, extension };
}

export function buildAvatarPath({
  userId,
  extension,
  now = Date.now(),
}: {
  userId: string;
  extension: (typeof AVATAR_MIME_EXTENSIONS)[AvatarMimeType];
  now?: number;
}): string {
  return `avatars/${getSafeAvatarUserId(userId)}/avatar-${now}.${extension}`;
}

export function getSafeAvatarUserId(userId: string): string {
  return userId.replace(/[^a-zA-Z0-9_-]/g, "_");
}

export async function uploadAvatarToBlob({
  file,
  userId,
}: {
  file: File;
  userId: string;
}): Promise<PutBlobResult> {
  const validation = validateAvatarFile(file);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  return put(
    buildAvatarPath({ userId, extension: validation.extension }),
    file,
    {
      access: "public",
      addRandomSuffix: true,
      contentType: file.type,
    },
  );
}

export function isBlobAvatarUrl(url: string | null | undefined): url is string {
  if (!url) return false;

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

export function isUserBlobAvatarUrl({
  url,
  userId,
}: {
  url: string | null | undefined;
  userId: string;
}): boolean {
  if (!isBlobAvatarUrl(url)) return false;

  try {
    const parsed = new URL(url);
    return parsed.pathname.startsWith(`/avatars/${getSafeAvatarUserId(userId)}/`);
  } catch {
    return false;
  }
}

export async function deleteBlobAvatar(
  url: string | null | undefined,
): Promise<void> {
  if (!isBlobAvatarUrl(url)) return;
  await del(url);
}
