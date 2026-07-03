import { test as setup, expect } from "@playwright/test";
import { setupClerkTestingToken } from "@clerk/testing/playwright";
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

  await setupClerkTestingToken({ page });
  await page.goto("/login");

  await page.getByRole("tab", { name: "Sign in" }).click();
  await page.getByPlaceholder("you@example.com").fill(testEmail);
  await page.getByPlaceholder("Password").fill(testPassword);
  await page.getByRole("button", { name: /^sign in$/i }).click();

  await page.waitForURL(
    (url) => url.pathname === "/dashboard" || url.pathname === "/onboarding",
    { timeout: 15000 },
  ).catch(async () => {
    const errorText = await page
      .locator("p")
      .last()
      .textContent()
      .catch(() => null);
    throw new Error(
      `Clerk test user could not sign in. Verify E2E_TEST_USER_EMAIL and E2E_TEST_USER_PASSWORD.${errorText ? ` Clerk returned: ${errorText}` : ""}`,
    );
  });

  const destination = await Promise.race([
    page
      .getByRole("button", { name: /copy my link/i })
      .waitFor({ state: "visible", timeout: 15000 })
      .then(() => "dashboard" as const),
    page
      .waitForURL((url) => url.pathname === "/onboarding", { timeout: 15000 })
      .then(() => "onboarding" as const),
  ]);

  if (destination === "onboarding") {
    throw new Error(
      "Clerk test user authenticated but has no Neon profile. Create or claim a profile for E2E_TEST_USER_EMAIL before running authenticated tests.",
    );
  }

  await expect(page).toHaveURL("/dashboard");
  await page.context().storageState({ path: authFile });
});
