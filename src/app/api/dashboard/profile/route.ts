import {
  readJsonObject,
  rejectUnexpectedFields,
  requireDashboardProfile,
} from "@/lib/api/dashboard-auth";
import {
  type UpdateProfileInput,
  updateProfileBySupabaseUserId,
} from "@/lib/db/profiles";

const PROFILE_FIELDS = [
  "display_name",
  "bio",
  "theme",
  "show_social_icons",
  "username",
  "avatar_url",
] as const;

function optionalStringOrNull(
  body: Record<string, unknown>,
  key: string,
): string | null | undefined {
  if (!(key in body)) return undefined;
  return body[key] as string | null;
}

export async function GET() {
  const auth = await requireDashboardProfile();
  if (!auth.ok) return auth.response;

  return Response.json({ profile: auth.profile });
}

export async function PATCH(request: Request) {
  const auth = await requireDashboardProfile();
  if (!auth.ok) return auth.response;

  const body = await readJsonObject(request);
  if (!body) {
    return Response.json({ error: "invalid_body" }, { status: 400 });
  }

  const unexpected = rejectUnexpectedFields(body, PROFILE_FIELDS);
  if (unexpected) return unexpected;

  if (
    ("display_name" in body &&
      body.display_name !== null &&
      typeof body.display_name !== "string") ||
    ("bio" in body && body.bio !== null && typeof body.bio !== "string") ||
    ("avatar_url" in body &&
      body.avatar_url !== null &&
      typeof body.avatar_url !== "string") ||
    ("theme" in body && typeof body.theme !== "string") ||
    ("show_social_icons" in body &&
      typeof body.show_social_icons !== "boolean") ||
    ("username" in body && typeof body.username !== "string")
  ) {
    return Response.json({ error: "invalid" }, { status: 400 });
  }

  const updates: UpdateProfileInput = {};
  if ("display_name" in body) {
    updates.display_name = optionalStringOrNull(body, "display_name");
  }
  if ("bio" in body) {
    updates.bio = optionalStringOrNull(body, "bio");
  }
  if ("avatar_url" in body) {
    updates.avatar_url = optionalStringOrNull(body, "avatar_url");
  }
  if ("theme" in body) {
    updates.theme = body.theme as string;
  }
  if ("show_social_icons" in body) {
    updates.show_social_icons = body.show_social_icons as boolean;
  }
  if ("username" in body) {
    updates.username = body.username as string;
  }

  const result = await updateProfileBySupabaseUserId(auth.userId, updates);

  if (!result.ok) {
    const status =
      result.error === "not_found" ? 404 : result.error === "taken" ? 409 : 400;
    return Response.json(
      { error: result.error, message: result.message },
      { status },
    );
  }

  return Response.json({ profile: result.profile });
}
