import "server-only";

import { createClient } from "@/lib/supabase/server";

export type SupabaseCurrentUser =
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

export async function getCurrentSupabaseUser(): Promise<SupabaseCurrentUser> {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { authenticated: false, user: null };
  }

  return {
    authenticated: true,
    user: {
      id: user.id,
      email: user.email ?? null,
    },
  };
}
