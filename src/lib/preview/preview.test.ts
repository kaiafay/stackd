import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildPreviewPath, isProfileBlobPreviewUrl, validatePreviewImage } from "@/lib/blob/previews";
import {
  fetchLinkPreview,
  guardedFetch,
  parsePreviewMetadata,
} from "@/lib/preview/fetch-metadata";
import { isPrivateIp, parseHttpUrl } from "@/lib/preview/ssrf-guard";

test("rejects private and loopback IP addresses", () => {
  assert.equal(isPrivateIp("127.0.0.1"), true);
  assert.equal(isPrivateIp("10.0.0.1"), true);
  assert.equal(isPrivateIp("172.16.0.1"), true);
  assert.equal(isPrivateIp("192.168.1.10"), true);
  assert.equal(isPrivateIp("169.254.169.254"), true);
  assert.equal(isPrivateIp("::1"), true);
  assert.equal(isPrivateIp("fc00::1"), true);
  assert.equal(isPrivateIp("fe80::1"), true);
  assert.equal(isPrivateIp("8.8.8.8"), false);
});

test("accepts only http urls and rejects literal private hosts", () => {
  assert.equal(parseHttpUrl("file:///etc/passwd").ok, false);
  assert.equal(parseHttpUrl("http://127.0.0.1").ok, false);
  assert.equal(parseHttpUrl("https://example.com/path").ok, true);
});

test("parses preview metadata from head tags with fallbacks", () => {
  const metadata = parsePreviewMetadata(
    `
      <html>
        <head>
          <title>Fallback title</title>
          <meta name="description" content="Fallback description">
          <meta property="og:title" content="OG title &amp; more">
          <meta property="og:image" content="/image.png">
        </head>
        <body><meta property="og:title" content="Ignored"></body>
      </html>
    `,
    "https://example.com/articles/one",
  );

  assert.deepEqual(metadata, {
    title: "OG title & more",
    description: "Fallback description",
    imageUrl: "https://example.com/image.png",
  });
});

test("validates and scopes preview blob paths", () => {
  assert.deepEqual(
    validatePreviewImage({ contentType: "image/webp", size: 100 }),
    { ok: true, extension: "webp" },
  );
  assert.deepEqual(
    validatePreviewImage({ contentType: "text/html", size: 100 }),
    { ok: false, error: "unsupported_type" },
  );
  assert.equal(
    buildPreviewPath({
      profileId: "profile/one",
      linkId: "link-1",
      extension: "png",
      now: 123,
    }),
    "previews/profile_one/link-1-123.png",
  );
  assert.equal(
    isProfileBlobPreviewUrl({
      url: "https://abc.blob.vercel-storage.com/previews/profile_one/link-1.png",
      profileId: "profile/one",
    }),
    true,
  );
});

test("guardedFetch rejects redirect hops into private hosts", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => {
    return new Response(null, {
      status: 302,
      headers: { location: "http://127.0.0.1/metadata" },
    });
  });

  try {
    await assert.rejects(
      guardedFetch("http://93.184.216.34/page"),
      /private_host/,
    );
    assert.equal(fetchMock.mock.callCount(), 1);
  } finally {
    fetchMock.mock.restore();
  }
});

test("fetchLinkPreview returns failed when fetch times out", async () => {
  const fetchMock = mock.method(
    globalThis,
    "fetch",
    (_input: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("aborted", "AbortError"));
        });
      }),
  );

  try {
    const result = await fetchLinkPreview("http://93.184.216.34/page", 1);
    assert.equal(result.status, "failed");
    assert.equal(fetchMock.mock.callCount(), 1);
  } finally {
    fetchMock.mock.restore();
  }
});
