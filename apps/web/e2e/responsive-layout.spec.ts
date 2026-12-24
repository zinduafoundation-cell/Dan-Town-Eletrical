import { expect, test } from "@playwright/test";
import { inspectCurrentLayout } from "../lib/system-health/layout-check";

const viewports = [
  { label: "mobile", width: 390, height: 844 },
  { label: "tablet", width: 768, height: 1024 },
  { label: "desktop", width: 1440, height: 900 },
];

const routes = [
  "/",
  "/shop",
  "/categories",
  "/contact",
  "/cart",
  "/checkout",
  "/account",
  "/account/quotes",
  "/request-quote",
  "/centre",
  "/pos",
  "/staff",
];

for (const viewport of viewports) {
  for (const route of routes) {
    test(`${route} renders without horizontal overflow at ${viewport.label}`, async ({ page }) => {
      const pageErrors: string[] = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.addInitScript(() => {
        window.localStorage.setItem("dantown-onboarding-complete-v2", "true");
        window.localStorage.setItem("dantown-public-tour-v1", "seen");
        window.sessionStorage.setItem("dantown-splash-seen-v2", "true");
      });

      const response = await page.goto(route, { waitUntil: "load" });
      if (!response) throw new Error(`${route} did not return a page response.`);
      expect(response.status(), `${route} should not return a server error`).toBeLessThan(500);
      await expect(page.locator("body")).not.toBeEmpty();
      if (route === "/") {
        await expect(page.locator(".dantown-marketplace-home h1")).toHaveCount(1);
        const solarSection = page
          .locator(".dantown-marketplace-home > .dantown-section")
          .filter({ has: page.getByRole("heading", { name: "Solar deals", exact: true }) });
        if (await solarSection.count()) {
          expect(await solarSection.locator(".product-grid article").count()).toBeGreaterThan(0);
        }
      }
      if (route === "/centre") {
        await page.waitForURL((url) => url.pathname === "/403", { timeout: 5000 });
      } else {
        await page.waitForTimeout(300);
      }

      const layout = await page.evaluate(inspectCurrentLayout);
      expect(layout.contentWidth, `${route} overflows at ${viewport.label}`).toBeLessThanOrEqual(layout.viewportWidth + 2);
      expect(layout.clippedControls, `${route} has controls clipped at ${viewport.label}`).toEqual([]);
      expect(pageErrors, `${route} raised client runtime errors at ${viewport.label}`).toEqual([]);

      const sidebarToggle = page.locator(".responsive-sidebar-mobile-toggle");
      if (viewport.width <= 960 && await sidebarToggle.isVisible()) {
        await sidebarToggle.click();
        await expect(sidebarToggle).toHaveAttribute("aria-expanded", "true");
        await expect(sidebarToggle.locator("..")).toHaveClass(/is-mobile-open/);
        await expect(page.locator(".responsive-sidebar-shell.is-mobile-open .responsive-sidebar")).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
        const openLayout = await page.evaluate(inspectCurrentLayout);
        expect(openLayout.contentWidth, `${route} overflows with navigation open at ${viewport.label}`).toBeLessThanOrEqual(openLayout.viewportWidth + 2);
        expect(
          openLayout.clippedControls,
          `${route} has controls clipped with navigation open at ${viewport.label}`,
        ).toEqual([]);
      }
    });
  }
}
