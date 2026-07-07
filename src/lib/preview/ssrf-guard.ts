import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type SafeUrlResult =
  | { ok: true; url: URL }
  | { ok: false; reason: "invalid_url" | "unsupported_protocol" | "private_host" };

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) {
    return true;
  }

  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === "::1" || normalized === "::") return true;

  if (normalized.startsWith("::ffff:")) {
    return isPrivateIp(normalized.slice("::ffff:".length));
  }

  const firstSegment = normalized.split(":")[0];
  const first = Number.parseInt(firstSegment || "0", 16);
  if (!Number.isFinite(first)) return true;

  return (
    (first & 0xfe00) === 0xfc00 ||
    (first & 0xffc0) === 0xfe80 ||
    normalized.startsWith("64:ff9b:")
  );
}

export function isPrivateIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) return isPrivateIpv6(ip);
  return true;
}

export function parseHttpUrl(rawUrl: string): SafeUrlResult {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: "unsupported_protocol" };
  }

  const literalIp = isIP(url.hostname);
  if (literalIp && isPrivateIp(url.hostname)) {
    return { ok: false, reason: "private_host" };
  }

  return { ok: true, url };
}

export async function assertSafePreviewUrl(rawUrl: string): Promise<URL> {
  const parsed = parseHttpUrl(rawUrl);
  if (!parsed.ok) {
    throw new Error(parsed.reason);
  }

  const records = await lookup(parsed.url.hostname, { all: true, verbatim: true });
  if (records.length === 0 || records.some((record) => isPrivateIp(record.address))) {
    throw new Error("private_host");
  }

  return parsed.url;
}
