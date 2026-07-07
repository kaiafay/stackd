import "server-only";

import { and, asc, count, eq, inArray, or, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import type { Link } from "@/types";
import { links } from "./schema";
import type { Link as DbLink } from "./schema";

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
};

export type UpdateDashboardLinkInput = {
  title?: unknown;
  subtitle?: unknown;
  url?: unknown;
  enabled?: unknown;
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

  if (!title) {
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
      url:
        kind === "link" && typeof input.url === "string" && input.url.trim()
          ? normalizeUrl(input.url)
          : null,
      orderIndex: existingCount,
      kind,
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
    updates.url = input.url?.trim() ? normalizeUrl(input.url) : null;
  }
  if ("enabled" in input) {
    if (typeof input.enabled !== "boolean") {
      return { ok: false, error: "invalid" };
    }
    updates.enabled = input.enabled;
  }

  if (Object.keys(updates).length === 0) {
    const [link] = await db
      .select()
      .from(links)
      .where(and(eq(links.id, linkId), eq(links.profileId, profileId)))
      .limit(1);
    return link ? { ok: true, link: mapLink(link) } : { ok: false, error: "not_found" };
  }

  const [link] = await db
    .update(links)
    .set(updates)
    .where(and(eq(links.id, linkId), eq(links.profileId, profileId)))
    .returning();

  return link ? { ok: true, link: mapLink(link) } : { ok: false, error: "not_found" };
}

export async function deleteDashboardLinkForProfile(
  profileId: string,
  linkId: string,
): Promise<{ ok: true } | { ok: false; error: "not_found" }> {
  const [deleted] = await db
    .delete(links)
    .where(and(eq(links.id, linkId), eq(links.profileId, profileId)))
    .returning({ id: links.id });

  return deleted ? { ok: true } : { ok: false, error: "not_found" };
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
