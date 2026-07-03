import "server-only";

import { getCurrentClerkUserId } from "@/lib/auth/clerk-user";
import { getProfileByUserId } from "@/lib/db/profiles";
import type { Profile } from "@/types";

export type DashboardAuthResult =
  | { ok: true; profile: Profile; userId: string }
  | { ok: false; response: Response };

export async function requireDashboardProfile(): Promise<DashboardAuthResult> {
  const currentUser = await getCurrentClerkUserId();

  if (!currentUser.authenticated) {
    return {
      ok: false,
      response: Response.json({ error: "unauthenticated" }, { status: 401 }),
    };
  }

  const profile = await getProfileByUserId(currentUser.userId);

  if (!profile) {
    return {
      ok: false,
      response: Response.json({ error: "missing_profile" }, { status: 404 }),
    };
  }

  return { ok: true, profile, userId: currentUser.userId };
}

export async function readJsonObject(
  request: Request,
): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return null;
    }
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function rejectUnexpectedFields(
  body: Record<string, unknown>,
  allowedFields: readonly string[],
): Response | null {
  const allowed = new Set(allowedFields);
  const unexpected = Object.keys(body).filter((key) => !allowed.has(key));

  if (unexpected.length > 0) {
    return Response.json(
      { error: "unexpected_fields", fields: unexpected },
      { status: 400 },
    );
  }

  return null;
}
