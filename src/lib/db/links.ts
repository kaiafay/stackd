import "server-only";

import { and, asc, count, eq, inArray, or, sql } from "drizzle-orm";

import {
  deleteBlobPreview,
  isProfileBlobPreviewUrl,
} from "@/lib/blob/previews";
import { db } from "@/lib/db";
import type { Link } from "@/types";
import { links } from "./schema";
import type { Link as DbLink } from "./schema";

type PreviewStatus = NonNullable<Link["preview_status"]>;

function mapLink(row: DbLink): Link {
  return {
    id: row.id,
    profile_id: row.profileId,
    title: row.title,
    subtitle: row.subtitle,
    url: row.url,
    order_index: row.orderIndex,
    enabled: row.enabled,
    click_count: row.clickCount,
    kind: row.kind === "section" ? "section" : "link",
    preview_enabled: row.previewEnabled,
    preview_title: row.previewTitle,
    preview_description: row.previewDescription,
    preview_image_url: row.previewImageUrl,
    preview_status:
      row.previewStatus === "pending" ||
      row.previewStatus === "success" ||
      row.previewStatus === "failed" ||
      row.previewStatus === "no_data"
        ? row.previewStatus
        : null,
    preview_fetched_at: row.previewFetchedAt?.toISOString() ?? null,
  };
}

export async function getPublicLinksForProfile(
  profileId: string,
): Promise<Link[]> {
  const rows = await db
    .select()
    .from(links)
    .where(
      and(
        eq(links.profileId, profileId),
        or(eq(links.enabled, true), eq(links.kind, "section")),
      ),
    )
    .orderBy(asc(links.orderIndex));

  return rows.map((link) => mapLink(link));
}

export async function getDashboardLinksForProfile(
  profileId: string,
): Promise<Link[]> {
  const rows = await db
    .select()
    .from(links)
    .where(eq(links.profileId, profileId))
    .orderBy(asc(links.orderIndex));

  return rows.map((link) => mapLink(link));
}

export async function getClickLinkById(linkId: string): Promise<Link | null> {
  const [link] = await db
    .select()
    .from(links)
    .where(eq(links.id, linkId))
    .limit(1);

  return link ? mapLink(link) : null;
}

export async function incrementLinkClick(linkId: string): Promise<void> {
  await db
    .update(links)
    .set({ clickCount: sql`${links.clickCount} + 1` })
    .where(
      and(
        eq(links.id, linkId),
        eq(links.enabled, true),
        eq(links.kind, "link"),
      ),
    );
}

function normalizeUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export type CreateDashboardLinkInput = {
  title?: unknown;
  url?: unknown;
  kind?: unknown;
  previewEnabled?: unknown;
};

export type UpdateDashboardLinkInput = {
  title?: unknown;
  subtitle?: unknown;
  url?: unknown;
  enabled?: unknown;
  previewEnabled?: unknown;
};

export type LinkMutationResult =
  | { ok: true; link: Link }
  | { ok: false; error: "invalid" | "not_found" | "unknown"; message?: string };

export async function createDashboardLinkForProfile(
  profileId: string,
  input: CreateDashboardLinkInput,
): Promise<LinkMutationResult> {
  const kind = input.kind === "section" ? "section" : "link";
  const rawTitle = typeof input.title === "string" ? input.title.trim() : "";
  const title = rawTitle || (kind === "section" ? "New Section" : "");
  const previewEnabled =
    "previewEnabled" in input ? input.previewEnabled === true : false;
  const normalizedUrl =
    kind === "link" && typeof input.url === "string" && input.url.trim()
      ? normalizeUrl(input.url)
      : null;

  if (!title || (previewEnabled && (!normalizedUrl || kind !== "link"))) {
    return { ok: false, error: "invalid" };
  }

  const [{ value: existingCount }] = await db
    .select({ value: count() })
    .from(links)
    .where(eq(links.profileId, profileId));

  const [link] = await db
    .insert(links)
    .values({
      profileId,
      title,
      url: normalizedUrl,
      orderIndex: existingCount,
      kind,
      previewEnabled,
      previewStatus: previewEnabled ? "pending" : null,
    })
    .returning();

  return link ? { ok: true, link: mapLink(link) } : { ok: false, error: "unknown" };
}

export async function updateDashboardLinkForProfile(
  profileId: string,
  linkId: string,
  input: UpdateDashboardLinkInput,
): Promise<LinkMutationResult> {
  const updates: Partial<typeof links.$inferInsert> = {};
  let nextUrl: string | null | undefined;
  let nextPreviewEnabled: boolean | undefined;

  if ("title" in input) {
    if (typeof input.title !== "string" || !input.title.trim()) {
      return { ok: false, error: "invalid" };
    }
    updates.title = input.title.trim();
  }
  if ("subtitle" in input) {
    if (input.subtitle !== null && typeof input.subtitle !== "string") {
      return { ok: false, error: "invalid" };
    }
    updates.subtitle = input.subtitle?.trim() || null;
  }
  if ("url" in input) {
    if (input.url !== null && typeof input.url !== "string") {
      return { ok: false, error: "invalid" };
    }
    nextUrl = input.url?.trim() ? normalizeUrl(input.url) : null;
    updates.url = nextUrl;
  }
  if ("enabled" in input) {
    if (typeof input.enabled !== "boolean") {
      return { ok: false, error: "invalid" };
    }
    updates.enabled = input.enabled;
  }
  if ("previewEnabled" in input) {
    if (typeof input.previewEnabled !== "boolean") {
      return { ok: false, error: "invalid" };
    }
    nextPreviewEnabled = input.previewEnabled;
    updates.previewEnabled = nextPreviewEnabled;
  }

  const [current] = await db
    .select()
    .from(links)
    .where(and(eq(links.id, linkId), eq(links.profileId, profileId)))
    .limit(1);

  if (!current) {
    return { ok: false, error: "not_found" };
  }

  const resolvedUrl = nextUrl === undefined ? current.url : nextUrl;
  const resolvedPreviewEnabled =
    nextPreviewEnabled === undefined ? current.previewEnabled : nextPreviewEnabled;
  const urlChanged = nextUrl !== undefined && nextUrl !== current.url;
  const enabledChanged =
    nextPreviewEnabled !== undefined && nextPreviewEnabled !== current.previewEnabled;

  if (resolvedPreviewEnabled && (current.kind !== "link" || !resolvedUrl)) {
    return { ok: false, error: "invalid" };
  }

  let shouldDeleteCurrentPreviewImage = false;

  if (nextPreviewEnabled === false || (urlChanged && !resolvedPreviewEnabled)) {
    updates.previewStatus = null;
    updates.previewTitle = null;
    updates.previewDescription = null;
    updates.previewImageUrl = null;
    updates.previewFetchedAt = null;
    shouldDeleteCurrentPreviewImage = Boolean(current.previewImageUrl);
  } else if (
    resolvedPreviewEnabled &&
    (enabledChanged || urlChanged || current.previewStatus === null)
  ) {
    updates.previewStatus = "pending";
    updates.previewTitle = null;
    updates.previewDescription = null;
    updates.previewImageUrl = null;
    updates.previewFetchedAt = null;
    shouldDeleteCurrentPreviewImage = Boolean(current.previewImageUrl);
  }

  if (Object.keys(updates).length === 0) {
    return { ok: true, link: mapLink(current) };
  }

  const [link] = await db
    .update(links)
    .set(updates)
    .where(and(eq(links.id, linkId), eq(links.profileId, profileId)))
    .returning();

  if (
    shouldDeleteCurrentPreviewImage &&
    isProfileBlobPreviewUrl({ url: current.previewImageUrl, profileId })
  ) {
    try {
      await deleteBlobPreview(current.previewImageUrl);
    } catch (error) {
      console.error("Preview blob cleanup failed", error);
    }
  }

  return link ? { ok: true, link: mapLink(link) } : { ok: false, error: "not_found" };
}

export async function deleteDashboardLinkForProfile(
  profileId: string,
  linkId: string,
): Promise<{ ok: true } | { ok: false; error: "not_found" }> {
  const [deleted] = await db
    .delete(links)
    .where(and(eq(links.id, linkId), eq(links.profileId, profileId)))
    .returning({ id: links.id, previewImageUrl: links.previewImageUrl });

  if (deleted?.previewImageUrl && isProfileBlobPreviewUrl({ url: deleted.previewImageUrl, profileId })) {
    try {
      await deleteBlobPreview(deleted.previewImageUrl);
    } catch (error) {
      console.error("Preview blob cleanup failed", error);
    }
  }

  return deleted ? { ok: true } : { ok: false, error: "not_found" };
}

export function shouldFetchLinkPreview(link: Link): boolean {
  return (
    link.kind === "link" &&
    Boolean(link.url) &&
    link.preview_enabled &&
    link.preview_status === "pending"
  );
}

export async function getLinkPreviewJobInput(
  linkId: string,
): Promise<{
  id: string;
  profileId: string;
  url: string;
  previewImageUrl: string | null;
} | null> {
  const [link] = await db
    .select({
      id: links.id,
      profileId: links.profileId,
      url: links.url,
      kind: links.kind,
      previewEnabled: links.previewEnabled,
      previewStatus: links.previewStatus,
      previewImageUrl: links.previewImageUrl,
    })
    .from(links)
    .where(eq(links.id, linkId))
    .limit(1);

  if (
    !link ||
    link.kind !== "link" ||
    !link.url ||
    !link.previewEnabled ||
    link.previewStatus !== "pending"
  ) {
    return null;
  }

  return {
    id: link.id,
    profileId: link.profileId,
    url: link.url,
    previewImageUrl: link.previewImageUrl,
  };
}

export async function setLinkPreviewResult({
  linkId,
  profileId,
  expectedUrl,
  status,
  title,
  description,
  imageUrl,
}: {
  linkId: string;
  profileId: string;
  expectedUrl: string;
  status: PreviewStatus;
  title: string | null;
  description: string | null;
  imageUrl: string | null;
}): Promise<boolean> {
  const [updated] = await db
    .update(links)
    .set({
      previewStatus: status,
      previewTitle: title,
      previewDescription: description,
      previewImageUrl: imageUrl,
      previewFetchedAt: new Date(),
    })
    .where(
      and(
        eq(links.id, linkId),
        eq(links.profileId, profileId),
        eq(links.url, expectedUrl),
        eq(links.kind, "link"),
        eq(links.previewEnabled, true),
      ),
    )
    .returning({ id: links.id });

  return Boolean(updated);
}

export async function reorderDashboardLinksForProfile(
  profileId: string,
  orderedIds: string[],
): Promise<{ ok: true; links: Link[] } | { ok: false; error: "invalid" | "not_found" }> {
  if (orderedIds.length === 0 || new Set(orderedIds).size !== orderedIds.length) {
    return { ok: false, error: "invalid" };
  }

  const ownedLinks = await db
    .select({ id: links.id })
    .from(links)
    .where(eq(links.profileId, profileId));

  if (ownedLinks.length !== orderedIds.length) {
    return { ok: false, error: "invalid" };
  }

  const ownedIds = new Set(ownedLinks.map((link) => link.id));
  if (orderedIds.some((id) => !ownedIds.has(id))) {
    return { ok: false, error: "not_found" };
  }

  const orderCase = sql.join(
    orderedIds.map(
      (id, orderIndex) => sql`when ${links.id} = ${id} then ${orderIndex}`,
    ),
    sql.raw(" "),
  );

  await db
    .update(links)
    .set({ orderIndex: sql`case ${orderCase} else ${links.orderIndex} end` })
    .where(and(eq(links.profileId, profileId), inArray(links.id, orderedIds)));

  return { ok: true, links: await getDashboardLinksForProfile(profileId) };
}
