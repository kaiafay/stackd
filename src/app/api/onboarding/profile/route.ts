import {
  getCurrentClerkUser,
  getCurrentClerkUserId,
} from "@/lib/auth/clerk-user";
import { insertProfileForNewUser } from "@/lib/create-initial-profile";
import {
  claimProfileByEmailForUserId,
  getProfileByUserId,
  type ClaimProfileByEmailResult,
} from "@/lib/db/profiles";

async function readJsonObject(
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

function claimErrorResponse(result: Exclude<ClaimProfileByEmailResult, { ok: true }>) {
  const status =
    result.error === "conflict" || result.error === "account_exists"
      ? 409
      : result.error === "missing_email"
        ? 400
        : 500;

  return Response.json(
    { error: result.error, message: result.message },
    { status },
  );
}

export async function GET() {
  const currentUser = await getCurrentClerkUserId();
  if (!currentUser.authenticated) {
    return Response.json({ error: "unauthenticated" }, { status: 401 });
  }

  const existingProfile = await getProfileByUserId(currentUser.userId);
  return Response.json({ profile: existingProfile ?? null });
}

export async function POST(request: Request) {
  const currentUser = await getCurrentClerkUser();
  if (!currentUser.authenticated) {
    return Response.json({ error: "unauthenticated" }, { status: 401 });
  }

  const body = await readJsonObject(request);
  if (!body || typeof body.username !== "string") {
    return Response.json({ error: "invalid" }, { status: 400 });
  }

  const existingProfile = await getProfileByUserId(currentUser.user.id);
  if (existingProfile) {
    return Response.json({ profile: existingProfile }, { status: 200 });
  }

  const claimResult = await claimProfileByEmailForUserId({
    userId: currentUser.user.id,
    email: currentUser.user.email,
  });

  if (claimResult.ok) {
    return Response.json({ profile: claimResult.profile }, { status: 200 });
  }

  if (claimResult.error !== "not_found") {
    return claimErrorResponse(claimResult);
  }

  const result = await insertProfileForNewUser({
    userId: currentUser.user.id,
    username: body.username,
    email: currentUser.user.email,
  });

  if (!result.ok) {
    const status =
      result.error === "taken" || result.error === "account_exists" ? 409 : 400;
    return Response.json(
      { error: result.error, message: result.message },
      { status },
    );
  }

  return Response.json({ profile: result.profile }, { status: 201 });
}
