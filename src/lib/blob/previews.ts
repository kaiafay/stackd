import { del, put, type PutBlobResult } from "@vercel/blob";

export const MAX_PREVIEW_IMAGE_BYTES = 2 * 1024 * 1024;

export const PREVIEW_IMAGE_MIME_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

export type PreviewImageMimeType = keyof typeof PREVIEW_IMAGE_MIME_EXTENSIONS;

export type PreviewImageValidationResult =
  | { ok: true; extension: (typeof PREVIEW_IMAGE_MIME_EXTENSIONS)[PreviewImageMimeType] }
  | { ok: false; error: "empty" | "too_large" | "unsupported_type" };

export function validatePreviewImage({
  contentType,
  size,
}: {
  contentType: string | null;
  size: number;
}): PreviewImageValidationResult {
  if (size <= 0) {
    return { ok: false, error: "empty" };
  }

  if (size > MAX_PREVIEW_IMAGE_BYTES) {
    return { ok: false, error: "too_large" };
  }

  const extension = PREVIEW_IMAGE_MIME_EXTENSIONS[contentType as PreviewImageMimeType];
  if (!extension) {
    return { ok: false, error: "unsupported_type" };
  }

  return { ok: true, extension };
}

export function getSafePreviewProfileId(profileId: string): string {
  return profileId.replace(/[^a-zA-Z0-9_-]/g, "_");
}

export function buildPreviewPath({
  profileId,
  linkId,
  extension,
  now = Date.now(),
}: {
  profileId: string;
  linkId: string;
  extension: (typeof PREVIEW_IMAGE_MIME_EXTENSIONS)[PreviewImageMimeType];
  now?: number;
}): string {
  return `previews/${getSafePreviewProfileId(profileId)}/${linkId}-${now}.${extension}`;
}

export async function uploadPreviewImageToBlob({
  body,
  contentType,
  profileId,
  linkId,
}: {
  body: Blob;
  contentType: string;
  profileId: string;
  linkId: string;
}): Promise<PutBlobResult> {
  const validation = validatePreviewImage({ contentType, size: body.size });
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  return put(
    buildPreviewPath({ profileId, linkId, extension: validation.extension }),
    body,
    {
      access: "public",
      addRandomSuffix: true,
      contentType,
    },
  );
}

export function isBlobPreviewUrl(url: string | null | undefined): url is string {
  if (!url) return false;

  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.endsWith(".blob.vercel-storage.com") &&
      parsed.pathname.startsWith("/previews/")
    );
  } catch {
    return false;
  }
}

export function isProfileBlobPreviewUrl({
  url,
  profileId,
}: {
  url: string | null | undefined;
  profileId: string;
}): boolean {
  if (!isBlobPreviewUrl(url)) return false;

  try {
    const parsed = new URL(url);
    return parsed.pathname.startsWith(`/previews/${getSafePreviewProfileId(profileId)}/`);
  } catch {
    return false;
  }
}

export async function deleteBlobPreview(
  url: string | null | undefined,
): Promise<void> {
  if (!isBlobPreviewUrl(url)) return;
  await del(url);
}
