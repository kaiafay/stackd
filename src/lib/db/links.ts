import "server-only";

import { and, asc, eq, or, sql } from "drizzle-orm";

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
