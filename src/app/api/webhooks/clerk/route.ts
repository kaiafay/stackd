import { verifyWebhook } from "@clerk/nextjs/webhooks";
import type { NextRequest } from "next/server";
import { deleteProfileByUserId } from "@/lib/db/profiles";

export async function POST(request: NextRequest) {
  let event;
  try {
    event = await verifyWebhook(request);
  } catch {
    return Response.json({ error: "invalid_signature" }, { status: 400 });
  }

  if (event.type !== "user.deleted") {
    return Response.json({ received: true, ignored: true });
  }

  const userId = event.data.id;
  if (!userId) {
    return Response.json({ error: "missing_user_id" }, { status: 400 });
  }

  const deleted = await deleteProfileByUserId(userId);
  return Response.json({ received: true, deleted });
}
