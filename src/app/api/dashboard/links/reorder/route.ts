import {
  readJsonObject,
  rejectUnexpectedFields,
  requireDashboardProfile,
} from "@/lib/api/dashboard-auth";
import { reorderDashboardLinksForProfile } from "@/lib/db/links";

const REORDER_FIELDS = ["orderedIds", "links"] as const;

function getOrderedIds(body: Record<string, unknown>): string[] | null {
  if (Array.isArray(body.orderedIds)) {
    return body.orderedIds.every((id) => typeof id === "string")
      ? body.orderedIds
      : null;
  }

  if (Array.isArray(body.links)) {
    const ids = body.links.map((link) => {
      if (!link || typeof link !== "object" || Array.isArray(link)) return null;
      return "id" in link && typeof link.id === "string" ? link.id : null;
    });

    return ids.every((id): id is string => typeof id === "string") ? ids : null;
  }

  return null;
}

export async function PATCH(request: Request) {
  const auth = await requireDashboardProfile();
  if (!auth.ok) return auth.response;

  const body = await readJsonObject(request);
  if (!body) {
    return Response.json({ error: "invalid_body" }, { status: 400 });
  }

  const unexpected = rejectUnexpectedFields(body, REORDER_FIELDS);
  if (unexpected) return unexpected;

  const orderedIds = getOrderedIds(body);
  if (!orderedIds) {
    return Response.json({ error: "invalid" }, { status: 400 });
  }

  const result = await reorderDashboardLinksForProfile(
    auth.profile.id,
    orderedIds,
  );

  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: result.error === "not_found" ? 404 : 400 },
    );
  }

  return Response.json({ links: result.links });
}
