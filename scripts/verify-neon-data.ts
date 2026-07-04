import { readFile } from "node:fs/promises";
import path from "node:path";

import "dotenv/config";
import { sql } from "drizzle-orm";

import { db } from "../src/lib/db";

type ExportedProfile = {
  id: string;
};

type ExportedLink = {
  id: string;
};

type CountRow = {
  count: string | number;
};

const dataDir = path.join(process.cwd(), ".migration-data");

// Historical one-off migration verifier from the Supabase-to-Neon cutover.
// Not used by app runtime or CI.

async function readJsonFile<T>(filename: string): Promise<T> {
  const filePath = path.join(dataDir, filename);
  const contents = await readFile(filePath, "utf8");
  return JSON.parse(contents) as T;
}

async function count(query: ReturnType<typeof sql>): Promise<number> {
  const result = await db.execute<CountRow>(query);
  return Number(result.rows[0]?.count ?? 0);
}

function assertEqual(label: string, actual: number, expected: number) {
  if (actual !== expected) {
    throw new Error(`${label} mismatch: expected ${expected}, got ${actual}`);
  }
}

async function main() {
  const [profiles, links] = await Promise.all([
    readJsonFile<ExportedProfile[]>("profiles.json"),
    readJsonFile<ExportedLink[]>("links.json"),
  ]);

  const [
    profileCount,
    linkCount,
    nullThemeCount,
    nullEnabledCount,
    nullClickCountCount,
    orphanLinkCount,
  ] = await Promise.all([
    count(sql`SELECT count(*)::int AS count FROM profiles`),
    count(sql`SELECT count(*)::int AS count FROM links`),
    count(sql`SELECT count(*)::int AS count FROM profiles WHERE theme IS NULL`),
    count(sql`SELECT count(*)::int AS count FROM links WHERE enabled IS NULL`),
    count(sql`SELECT count(*)::int AS count FROM links WHERE click_count IS NULL`),
    count(sql`
      SELECT count(*)::int AS count
      FROM links
      LEFT JOIN profiles ON profiles.id = links.profile_id
      WHERE profiles.id IS NULL
    `),
  ]);

  assertEqual("Profile count", profileCount, profiles.length);
  assertEqual("Link count", linkCount, links.length);
  assertEqual("Null profile theme count", nullThemeCount, 0);
  assertEqual("Null link enabled count", nullEnabledCount, 0);
  assertEqual("Null link click_count count", nullClickCountCount, 0);
  assertEqual("Orphan link count", orphanLinkCount, 0);

  console.log(`Verified ${profileCount} profiles and ${linkCount} links in Neon`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
