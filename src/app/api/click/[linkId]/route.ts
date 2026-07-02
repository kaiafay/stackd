import { getClickLinkById, incrementLinkClick } from "@/lib/db/links";
import { redirect } from "next/navigation";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ linkId: string }> },
) {
  const { linkId } = await params;
  const link = await getClickLinkById(linkId);

  if (!link || !link.enabled) {
    return new Response("Not Found", { status: 404 });
  }

  if (link.kind === "section" || !link.url) {
    return new Response("Bad Request", { status: 400 });
  }

  // Only allow safe http/https URLs — reject javascript:, data:, etc.
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(link.url);
  } catch {
    return new Response("Bad Request", { status: 400 });
  }
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    return new Response("Bad Request", { status: 400 });
  }

  // Atomic server-side increment — no read-modify-write race.
  await incrementLinkClick(linkId);

  // redirect() throws internally in Next.js, so the update above must be
  // awaited before this line — not after.
  // Use parsedUrl.href (the canonicalized form) rather than the raw DB value.
  redirect(parsedUrl.href);
}
