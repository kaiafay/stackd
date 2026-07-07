import { deleteBlobPreview, uploadPreviewImageToBlob } from "@/lib/blob/previews";
import {
  getLinkPreviewJobInput,
  setLinkPreviewResult,
} from "@/lib/db/links";
import {
  fetchLinkPreview,
  guardedFetch,
  type LinkPreviewMetadata,
} from "@/lib/preview/fetch-metadata";

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const IMAGE_TIMEOUT_MS = 5_000;

async function readCappedBlob(
  response: Response,
  signal: AbortSignal,
): Promise<Blob | null> {
  const declaredSize = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredSize) && declaredSize > MAX_IMAGE_BYTES) {
    return null;
  }

  if (!response.body) return null;

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    signal.throwIfAborted();
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;

    total += value.byteLength;
    if (total > MAX_IMAGE_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  signal.throwIfAborted();
  const bytes = Buffer.concat(chunks);
  const body = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;

  return new Blob([body], {
    type: response.headers.get("content-type")?.split(";")[0]?.trim() ?? "",
  });
}

async function uploadPreviewImage({
  imageUrl,
  profileId,
  linkId,
}: {
  imageUrl: string | null;
  profileId: string;
  linkId: string;
}): Promise<string | null> {
  if (!imageUrl) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), IMAGE_TIMEOUT_MS);

  try {
    const response = await guardedFetch(imageUrl, {
      headers: {
        Accept: "image/jpeg,image/png,image/webp",
        "User-Agent": "StackdLinkPreview/1.0",
      },
      signal: controller.signal,
    });

    if (!response.ok) return null;

    const contentType = response.headers.get("content-type")?.split(";")[0]?.trim();
    if (
      contentType !== "image/jpeg" &&
      contentType !== "image/png" &&
      contentType !== "image/webp"
    ) {
      return null;
    }

    const body = await readCappedBlob(response, controller.signal);
    if (!body) return null;

    controller.signal.throwIfAborted();
    const blob = await uploadPreviewImageToBlob({
      body,
      contentType,
      profileId,
      linkId,
    });

    return blob.url;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function resolveStatus(
  metadata: LinkPreviewMetadata,
  imageUrl: string | null,
  fetchedStatus: "success" | "no_data" | "failed",
) {
  if (fetchedStatus === "failed") return "failed";
  if (metadata.title || metadata.description || imageUrl) return "success";
  return "no_data";
}

export async function runLinkPreviewFetch(linkId: string): Promise<void> {
  const job = await getLinkPreviewJobInput(linkId);
  if (!job) return;

  let uploadedImageUrl: string | null = null;

  try {
    const result = await fetchLinkPreview(job.url);
    uploadedImageUrl = await uploadPreviewImage({
      imageUrl: result.metadata.imageUrl,
      profileId: job.profileId,
      linkId: job.id,
    });

    const wroteResult = await setLinkPreviewResult({
      linkId: job.id,
      profileId: job.profileId,
      expectedUrl: job.url,
      status: resolveStatus(result.metadata, uploadedImageUrl, result.status),
      title: result.metadata.title,
      description: result.metadata.description,
      imageUrl: uploadedImageUrl,
    });

    if (!wroteResult && uploadedImageUrl) {
      await deleteBlobPreview(uploadedImageUrl);
    }
  } catch (error) {
    if (uploadedImageUrl) {
      try {
        await deleteBlobPreview(uploadedImageUrl);
      } catch (cleanupError) {
        console.error("Preview blob cleanup failed", cleanupError);
      }
    }

    await setLinkPreviewResult({
      linkId: job.id,
      profileId: job.profileId,
      expectedUrl: job.url,
      status: "failed",
      title: null,
      description: null,
      imageUrl: null,
    });

    console.error("Link preview fetch failed", error);
  }
}
