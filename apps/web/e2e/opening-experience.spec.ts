import { expect, test } from "@playwright/test";

test("the Dantown introduction is responsive, completable, and not repeated after completion", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => {
    window.sessionStorage.setItem("dantown-splash-seen-v2", "true");
    window.localStorage.removeItem("dantown-onboarding-complete-v2");
  });

  await page.goto("/?intro=1");

  const introduction = page.locator(".dantown-onboarding");
  await expect(introduction).toBeVisible();
  await expect(introduction).toHaveAttribute("role", "dialog");
  await expect(page).toHaveURL(/\/?intro=1$/);
  await expect(introduction.getByText("Solar systems")).toBeVisible();
  await expect(introduction.getByText("Electrical essentials")).toBeVisible();

  const initialDimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    documentWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
  }));
  expect(initialDimensions.documentWidth).toBeLessThanOrEqual(initialDimensions.clientWidth + 2);

  await introduction.getByRole("button", { name: "Next", exact: true }).click();
  await expect(introduction.getByRole("heading", { name: "Your power solutions, all in one place." })).toBeVisible();
  await introduction.getByRole("button", { name: "Next", exact: true }).click();
  await expect(introduction.getByRole("heading", { name: "Your complete power partner." })).toBeVisible();
  await introduction.getByRole("button", { name: "Get started", exact: true }).click();

  await expect(introduction).toBeHidden();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem("dantown-onboarding-complete-v2"))).toBe("true");

  await page.reload();
  await expect(page.getByRole("dialog")).toBeHidden();
});
