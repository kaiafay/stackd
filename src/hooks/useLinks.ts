"use client";

import { useState, useEffect } from "react";
import { fetchJson } from "@/lib/client-api";
import type { Link } from "@/types";

export type LinkUpdateInput = Partial<
  Pick<Link, "title" | "subtitle" | "url" | "enabled">
> & {
  previewEnabled?: boolean;
};

export function useLinks(profileId: string) {
  const [links, setLinks] = useState<Link[]>([]);
  const [loading, setLoading] = useState(true);
  const hasPendingPreview = links.some(
    (link) =>
      link.kind === "link" &&
      link.preview_enabled &&
      link.preview_status === "pending",
  );

  useEffect(() => {
    if (!profileId) {
      let cancelled = false;
      Promise.resolve().then(() => {
        if (!cancelled) {
          setLinks([]);
          setLoading(false);
        }
      });
      return () => {
        cancelled = true;
      };
    }
    let cancelled = false;
    async function loadLinks() {
      setLoading(true);
      const result = await fetchJson<{ links: Link[] }>("/api/dashboard/links");
      if (!cancelled) {
        setLinks(result.data?.links ?? []);
        setLoading(false);
      }
    }
    loadLinks();
    return () => {
      cancelled = true;
    };
  }, [profileId]);

  useEffect(() => {
    if (!profileId || !hasPendingPreview) return;

    let cancelled = false;
    let attempts = 0;
    const interval = window.setInterval(async () => {
      attempts += 1;
      if (attempts > 15) {
        window.clearInterval(interval);
        return;
      }

      const result = await fetchJson<{ links: Link[] }>("/api/dashboard/links");
      if (!cancelled) {
        setLinks(result.data?.links ?? []);
      }
    }, 3_000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [hasPendingPreview, profileId]);

  async function addLink(title: string, url: string): Promise<{ error: Error | null }> {
    const result = await fetchJson<{ link: Link }>("/api/dashboard/links", {
      method: "POST",
      body: { title, url, kind: "link" },
    });
    if (result.error) return { error: new Error(result.error.message) };
    setLinks((prev) => [...prev, result.data.link]);
    return { error: null };
  }

  async function addSection(): Promise<{ error: Error | null }> {
    const result = await fetchJson<{ link: Link }>("/api/dashboard/links", {
      method: "POST",
      body: { title: "New Section", kind: "section" },
    });
    if (result.error) return { error: new Error(result.error.message) };
    setLinks((prev) => [...prev, result.data.link]);
    return { error: null };
  }

  async function updateLink(
    id: string,
    updates: LinkUpdateInput,
  ): Promise<{ error: { message: string } | null }> {
    const result = await fetchJson<{ link: Link }>(`/api/dashboard/links/${id}`, {
      method: "PATCH",
      body: updates,
    });
    if (result.data) {
      setLinks((prev) => prev.map((l) => (l.id === id ? result.data.link : l)));
    }
    return { error: result.error };
  }

  async function deleteLink(id: string): Promise<{ error: { message: string } | null }> {
    const result = await fetchJson<null>(`/api/dashboard/links/${id}`, {
      method: "DELETE",
    });
    if (!result.error) setLinks((prev) => prev.filter((l) => l.id !== id));
    return { error: result.error };
  }

  async function reorderLinks(reordered: Link[]) {
    const previous = links;
    setLinks(reordered);
    const result = await fetchJson<{ links: Link[] }>("/api/dashboard/links/reorder", {
      method: "PATCH",
      body: { orderedIds: reordered.map((link) => link.id) },
    });
    if (result.error) {
      setLinks(previous);
    } else {
      setLinks(result.data.links);
    }
  }

  return { links, loading, addLink, addSection, updateLink, deleteLink, reorderLinks };
}
