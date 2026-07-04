import { clerkClient } from "@clerk/nextjs/server";
import { deleteBlobAvatar, isUserBlobAvatarUrl } from "@/lib/blob/avatars";
import { getCurrentClerkUserId } from "@/lib/auth/clerk-user";
import {
  deleteProfileByUserId,
  getProfileByUserId,
} from "@/lib/db/profiles";

export async function DELETE() {
  const currentUser = await getCurrentClerkUserId();
  if (!currentUser.authenticated) {
    return Response.json({ error: "unauthenticated" }, { status: 401 });
  }

  const { userId } = currentUser;
  const profile = await getProfileByUserId(userId);
  const avatarUrl = profile?.avatar_url ?? null;

  try {
    const client = await clerkClient();
    await client.users.deleteUser(userId);
  } catch {
    return Response.json({ error: "delete_failed" }, { status: 500 });
  }

  let profileDeleted = false;
  let profileCleanupPending = false;
  let avatarDeleted = false;
  let avatarCleanupPending = false;

  if (profile) {
    try {
      profileDeleted = await deleteProfileByUserId(userId);
    } catch (error) {
      profileCleanupPending = true;
      console.error("Account profile cleanup failed", error);
    }
  }

  if (isUserBlobAvatarUrl({ url: avatarUrl, userId })) {
    try {
      await deleteBlobAvatar(avatarUrl);
      avatarDeleted = true;
    } catch (error) {
      avatarCleanupPending = true;
      console.error("Account avatar cleanup failed", error);
    }
  }

  return Response.json(
    {
      deleted: true,
      profileDeleted,
      avatarDeleted,
      cleanupPending: profileCleanupPending || avatarCleanupPending,
    },
    { status: profileCleanupPending ? 202 : 200 },
  );
}
