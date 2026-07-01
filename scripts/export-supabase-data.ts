import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { requireEnv } from "./lib/env";

type SupabaseProfile = {
  id: string;
  user_id: string;
  username: string;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  theme: string | null;
  created_at: string | null;
  show_social_icons: boolean;
};

type SupabaseLink = {
  id: string;
  profile_id: string;
  title: string;
  url: string | null;
  order_index: number;
  enabled: boolean | null;
  click_count: number | null;
  created_at: string | null;
  subtitle: string | null;
  kind: "link" | "section";
};

type ExportedProfile = SupabaseProfile & {
  email: string;
};

const outputDir = path.join(process.cwd(), ".migration-data");

async function listAuthUserEmails(
  supabase: SupabaseClient,
): Promise<Map<string, string>> {
  const emails = new Map<string, string>();
  const perPage = 1000;

  for (let page = 1; ; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage,
    });

    if (error) {
      throw new Error(`Failed to list Supabase auth users: ${error.message}`);
    }

    for (const user of data.users) {
      if (user.email) {
        emails.set(user.id, user.email);
      }
    }

    if (data.users.length < perPage) {
      break;
    }
  }

  return emails;
}

async function main() {
  const supabaseUrl = requireEnv("NEXT_PUBLIC_SUPABASE_URL");
  const serviceRoleKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const [{ data: profiles, error: profilesError }, { data: links, error: linksError }] =
    await Promise.all([
      supabase.from("profiles").select("*").returns<SupabaseProfile[]>(),
      supabase.from("links").select("*").returns<SupabaseLink[]>(),
    ]);

  if (profilesError) {
    throw new Error(`Failed to export profiles: ${profilesError.message}`);
  }

  if (linksError) {
    throw new Error(`Failed to export links: ${linksError.message}`);
  }

  const authEmails = await listAuthUserEmails(supabase);
  const exportedProfiles: ExportedProfile[] = [];
  const profileIds = new Set<string>();
  const missingProfileEmails: string[] = [];

  for (const profile of profiles ?? []) {
    const email = authEmails.get(profile.user_id);

    if (!email) {
      missingProfileEmails.push(profile.id);
      continue;
    }

    profileIds.add(profile.id);
    exportedProfiles.push({
      ...profile,
      email,
    });
  }

  if (missingProfileEmails.length > 0) {
    throw new Error(
      `Profiles missing matching auth user/email: ${missingProfileEmails.join(", ")}`,
    );
  }

  const orphanLinks = (links ?? []).filter((link) => !profileIds.has(link.profile_id));

  if (orphanLinks.length > 0) {
    throw new Error(
      `Links with profile_id not present in exported profiles: ${orphanLinks
        .map((link) => link.id)
        .join(", ")}`,
    );
  }

  await mkdir(outputDir, { recursive: true });

  await Promise.all([
    writeFile(
      path.join(outputDir, "profiles.json"),
      `${JSON.stringify(exportedProfiles, null, 2)}\n`,
    ),
    writeFile(path.join(outputDir, "links.json"), `${JSON.stringify(links ?? [], null, 2)}\n`),
  ]);

  console.log(`Exported ${exportedProfiles.length} profiles to .migration-data/profiles.json`);
  console.log(`Exported ${(links ?? []).length} links to .migration-data/links.json`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
