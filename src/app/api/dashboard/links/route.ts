import {
  readJsonObject,
  rejectUnexpectedFields,
  requireDashboardProfile,
} from "@/lib/api/dashboard-auth";
import {
  createDashboardLinkForProfile,
  getDashboardLinksForProfile,
} from "@/lib/db/links";

const CREATE_LINK_FIELDS = ["title", "url", "kind"] as const;

export async function GET() {
  const auth = await requireDashboardProfile();
  if (!auth.ok) return auth.response;

  const links = await getDashboardLinksForProfile(auth.profile.id);
  return Response.json({ links });
}

export async function POST(request: Request) {
  const auth = await requireDashboardProfile();
  if (!auth.ok) return auth.response;

  const body = await readJsonObject(request);
  if (!body) {
    return Response.json({ error: "invalid_body" }, { status: 400 });
  }

  const unexpected = rejectUnexpectedFields(body, CREATE_LINK_FIELDS);
  if (unexpected) return unexpected;

  if (
    "kind" in body &&
    body.kind !== undefined &&
    body.kind !== "link" &&
    body.kind !== "section"
  ) {
    return Response.json({ error: "invalid" }, { status: 400 });
  }
  if (
    ("title" in body && typeof body.title !== "string") ||
    ("url" in body && body.url !== null && typeof body.url !== "string")
  ) {
    return Response.json({ error: "invalid" }, { status: 400 });
  }

  const result = await createDashboardLinkForProfile(auth.profile.id, body);
  if (!result.ok) {
    return Response.json(
      { error: result.error, message: result.message },
      { status: 400 },
    );
  }

  return Response.json({ link: result.link }, { status: 201 });
}
