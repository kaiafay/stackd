import { test as setup, expect } from "@playwright/test";
import path from "path";

const authFile = path.join(__dirname, "../playwright/.auth/user.json");

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

setup("authenticate Clerk test user", async ({ page }) => {
  const testEmail = requireEnv("E2E_TEST_USER_EMAIL");
  const testPassword = requireEnv("E2E_TEST_USER_PASSWORD");

  await page.goto("/login");

  await page.getByRole("tab", { name: "Sign in" }).click();
  await page.getByPlaceholder("you@example.com").fill(testEmail);
  await page.getByPlaceholder("Password").fill(testPassword);
  await page.getByRole("button", { name: /^sign in$/i }).click();

  await page.waitForURL(
    (url) =>
      url.pathname === "/dashboard" ||
      url.pathname === "/onboarding" ||
      url.pathname === "/login",
    { timeout: 15000 },
  );

  const pathname = new URL(page.url()).pathname;
  if (pathname === "/onboarding") {
    throw new Error(
      "Clerk test user authenticated but has no Neon profile. Create or claim a profile for E2E_TEST_USER_EMAIL before running authenticated tests.",
    );
  }

  if (pathname === "/login") {
    throw new Error(
      "Clerk test user could not sign in. Verify E2E_TEST_USER_EMAIL and E2E_TEST_USER_PASSWORD.",
    );
  }

  await expect(page).toHaveURL("/dashboard");
  await page.context().storageState({ path: authFile });
});
