import "server-only";

import { auth, currentUser } from "@clerk/nextjs/server";
import type { User } from "@clerk/nextjs/server";

export type ClerkCurrentUser =
  | {
      authenticated: true;
      user: {
        id: string;
        email: string | null;
      };
    }
  | {
      authenticated: false;
      user: null;
    };

export type ClerkCurrentUserId =
  | {
      authenticated: true;
      userId: string;
    }
  | {
      authenticated: false;
      userId: null;
    };

function normalizeEmail(email: string | null | undefined): string | null {
  const normalized = email?.trim().toLowerCase();
  return normalized?.includes("@") ? normalized : null;
}

function getVerifiedClaimingEmail(user: User): string | null {
  const primaryEmail = user.emailAddresses.find(
    (email) => email.id === user.primaryEmailAddressId,
  );
  const verifiedPrimaryEmail =
    primaryEmail?.verification?.status === "verified" ? primaryEmail : null;
  const verifiedEmail = user.emailAddresses.find(
    (email) => email.verification?.status === "verified",
  );

  return normalizeEmail(
    verifiedPrimaryEmail?.emailAddress ??
      verifiedEmail?.emailAddress,
  );
}

export async function getCurrentClerkUserId(): Promise<ClerkCurrentUserId> {
  const { userId } = await auth();
  if (!userId) {
    return { authenticated: false, userId: null };
  }

  return { authenticated: true, userId };
}

export async function getCurrentClerkUser(): Promise<ClerkCurrentUser> {
  const currentUserId = await getCurrentClerkUserId();
  if (!currentUserId.authenticated) {
    return { authenticated: false, user: null };
  }

  const user = await currentUser();
  if (!user) {
    return { authenticated: false, user: null };
  }

  return {
    authenticated: true,
    user: {
      id: currentUserId.userId,
      email: getVerifiedClaimingEmail(user),
    },
  };
}
