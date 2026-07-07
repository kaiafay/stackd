import {
  readJsonObject,
  rejectUnexpectedFields,
  requireDashboardProfile,
} from "@/lib/api/dashboard-auth";
import {
  deleteDashboardLinkForProfile,
  shouldFetchLinkPreview,
  updateDashboardLinkForProfile,
} from "@/lib/db/links";
import { runLinkPreviewFetch } from "@/lib/preview/run-preview-fetch";
import { after } from "next/server";

const UPDATE_LINK_FIELDS = ["title", "subtitle", "url", "enabled", "previewEnabled"] as const;

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ linkId: string }> },
) {
  const auth = await requireDashboardProfile();
  if (!auth.ok) return auth.response;

  const body = await readJsonObject(request);
  if (!body) {
    return Response.json({ error: "invalid_body" }, { status: 400 });
  }

  const unexpected = rejectUnexpectedFields(body, UPDATE_LINK_FIELDS);
  if (unexpected) return unexpected;

  const { linkId } = await params;
  const result = await updateDashboardLinkForProfile(auth.profile.id, linkId, body);

  if (!result.ok) {
    return Response.json(
      { error: result.error, message: result.message },
      { status: result.error === "not_found" ? 404 : 400 },
    );
  }

  if (shouldFetchLinkPreview(result.link)) {
    after(() => runLinkPreviewFetch(result.link.id));
  }

  return Response.json({ link: result.link });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ linkId: string }> },
) {
  const auth = await requireDashboardProfile();
  if (!auth.ok) return auth.response;

  const { linkId } = await params;
  const result = await deleteDashboardLinkForProfile(auth.profile.id, linkId);

  if (!result.ok) {
    return Response.json({ error: result.error }, { status: 404 });
  }

  return new Response(null, { status: 204 });
}
