import { expect, test } from "@playwright/test";

test("offers a safe saved storefront route and resumes it on request", async ({ page }) => {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ userId: null }) }),
  );
  await page.addInitScript(() => {
    localStorage.setItem(
      "dantown-smart-resume:v1:guest",
      JSON.stringify({ pathname: "/solar", savedAt: Date.now() - 60_000 }),
    );
    localStorage.setItem("dantown-onboarding-complete-v2", "true");
    sessionStorage.setItem("dantown-splash-seen-v2", "true");
  });

  await page.goto("/");
  const notice = page.getByRole("complementary", { name: "Continue browsing" });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page).toHaveURL(/\/solar$/);
  await expect(notice).toBeHidden();
});
