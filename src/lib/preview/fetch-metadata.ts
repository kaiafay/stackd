import { assertSafePreviewUrl } from "./ssrf-guard";

const MAX_HTML_BYTES = 500 * 1024;
const MAX_REDIRECTS = 5;
const DEFAULT_TIMEOUT_MS = 5_000;

export type LinkPreviewMetadata = {
  title: string | null;
  description: string | null;
  imageUrl: string | null;
};

export type FetchLinkPreviewResult =
  | { status: "success"; metadata: LinkPreviewMetadata }
  | { status: "no_data"; metadata: LinkPreviewMetadata }
  | { status: "failed"; metadata: LinkPreviewMetadata };

const EMPTY_METADATA: LinkPreviewMetadata = {
  title: null,
  description: null,
  imageUrl: null,
};

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function getAttribute(tag: string, name: string): string | null {
  const pattern = new RegExp(
    `\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + "`" + `]+))`,
    "i",
  );
  const match = tag.match(pattern);
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? null;
}

function findMetaContent(head: string, attrName: "property" | "name", attrValue: string): string | null {
  const tags = head.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const candidate = getAttribute(tag, attrName);
    if (candidate?.toLowerCase() !== attrValue) continue;

    const content = getAttribute(tag, "content");
    if (content?.trim()) return decodeHtmlEntities(content);
  }
  return null;
}

function findTitle(head: string): string | null {
  const match = head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (!match?.[1]?.trim()) return null;
  return decodeHtmlEntities(match[1].replace(/<[^>]+>/g, ""));
}

function getHead(html: string): string {
  const match = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
  return match?.[1] ?? html.slice(0, MAX_HTML_BYTES);
}

export function parsePreviewMetadata(html: string, pageUrl: string): LinkPreviewMetadata {
  const head = getHead(html);
  const page = new URL(pageUrl);
  const rawImage =
    findMetaContent(head, "property", "og:image") ??
    findMetaContent(head, "name", "twitter:image");

  let imageUrl: string | null = null;
  if (rawImage) {
    try {
      imageUrl = new URL(rawImage, page).toString();
    } catch {
      imageUrl = null;
    }
  }

  return {
    title:
      findMetaContent(head, "property", "og:title") ??
      findMetaContent(head, "name", "twitter:title") ??
      findTitle(head),
    description:
      findMetaContent(head, "property", "og:description") ??
      findMetaContent(head, "name", "twitter:description") ??
      findMetaContent(head, "name", "description"),
    imageUrl,
  };
}

async function readCappedText(response: Response): Promise<string> {
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;

    total += value.byteLength;
    if (total > MAX_HTML_BYTES) {
      await reader.cancel();
      throw new Error("html_too_large");
    }
    chunks.push(value);
  }

  return new TextDecoder().decode(Buffer.concat(chunks));
}

export async function guardedFetch(
  rawUrl: string,
  init: RequestInit = {},
  redirectCount = 0,
): Promise<Response> {
  if (redirectCount > MAX_REDIRECTS) {
    throw new Error("too_many_redirects");
  }

  const url = await assertSafePreviewUrl(rawUrl);
  const response = await fetch(url, {
    ...init,
    redirect: "manual",
  });

  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    if (!location) throw new Error("redirect_without_location");

    const nextUrl = new URL(location, url).toString();
    return guardedFetch(nextUrl, init, redirectCount + 1);
  }

  return response;
}

export async function fetchLinkPreview(
  rawUrl: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<FetchLinkPreviewResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await guardedFetch(rawUrl, {
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "User-Agent": "StackdLinkPreview/1.0",
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return { status: "failed", metadata: EMPTY_METADATA };
    }

    const html = await readCappedText(response);
    const metadata = parsePreviewMetadata(html, response.url || rawUrl);
    const hasData = Boolean(metadata.title || metadata.description || metadata.imageUrl);

    return {
      status: hasData ? "success" : "no_data",
      metadata,
    };
  } catch {
    return { status: "failed", metadata: EMPTY_METADATA };
  } finally {
    clearTimeout(timeout);
  }
}
