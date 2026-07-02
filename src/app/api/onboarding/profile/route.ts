import { getCurrentSupabaseUser } from "@/lib/auth/supabase-user";
import { getProfileBySupabaseUserId } from "@/lib/db/profiles";
import { insertProfileForNewUser } from "@/lib/create-initial-profile";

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

export async function GET() {
  const currentUser = await getCurrentSupabaseUser();
  if (!currentUser.authenticated) {
    return Response.json({ error: "unauthenticated" }, { status: 401 });
  }

  const profile = await getProfileBySupabaseUserId(currentUser.user.id);
  return Response.json({ profile });
}

export async function POST(request: Request) {
  const currentUser = await getCurrentSupabaseUser();
  if (!currentUser.authenticated) {
    return Response.json({ error: "unauthenticated" }, { status: 401 });
  }

  const body = await readJsonObject(request);
  if (!body || typeof body.username !== "string") {
    return Response.json({ error: "invalid" }, { status: 400 });
  }

  const existingProfile = await getProfileBySupabaseUserId(currentUser.user.id);
  if (existingProfile) {
    return Response.json({ profile: existingProfile }, { status: 200 });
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
