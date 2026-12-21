import { expect, test } from "@playwright/test";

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
      if (route === "/centre") {
        await page.waitForURL((url) => url.pathname === "/403", { timeout: 5000 });
      } else {
        await page.waitForTimeout(300);
      }

      const inspectLayout = () => page.evaluate(() => {
        const viewportWidth = document.documentElement.clientWidth;
        const contentWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
        const clippedControls = [...document.querySelectorAll<HTMLElement>("a,button,input,select,textarea")]
          .flatMap((element) => {
            const rect = element.getBoundingClientRect();
            const style = window.getComputedStyle(element);
            if (element.closest('[aria-hidden="true"], [inert]')) return [];
            const sidebarShell = element.closest(".responsive-sidebar-shell");
            if (viewportWidth <= 960 && sidebarShell && !sidebarShell.classList.contains("is-mobile-open")) return [];
            let ancestor = element.parentElement;
            while (ancestor && ancestor !== document.body) {
              const ancestorStyle = window.getComputedStyle(ancestor);
              if (/(auto|scroll)/.test(ancestorStyle.overflowX) && ancestor.scrollWidth > ancestor.clientWidth + 1) {
                return [];
              }
              ancestor = ancestor.parentElement;
            }
            const clipped = rect.width > 0
              && rect.height > 0
              && style.visibility !== "hidden"
              && style.display !== "none"
              && (rect.left < -1 || rect.right > viewportWidth + 1);
            return clipped ? [{
              tag: element.tagName.toLowerCase(),
              label: (element.getAttribute("aria-label") || element.innerText || element.getAttribute("href") || "").trim().slice(0, 60),
              className: typeof element.className === "string" ? element.className.slice(0, 80) : "",
              left: Math.round(rect.left),
              right: Math.round(rect.right),
            }] : [];
          });
        return {
          viewportWidth,
          contentWidth,
          clippedControls,
          sidebarTransform: document.querySelector(".pos-sidebar")
            ? window.getComputedStyle(document.querySelector(".pos-sidebar")!).transform
            : null,
          sidebarShellClass: document.querySelector(".responsive-sidebar-shell")?.className ?? null,
        };
      });

      const layout = await inspectLayout();
      expect(layout.contentWidth, `${route} overflows at ${viewport.label}`).toBeLessThanOrEqual(layout.viewportWidth + 2);
      expect(layout.clippedControls, `${route} has controls clipped at ${viewport.label}`).toEqual([]);
      expect(pageErrors, `${route} raised client runtime errors at ${viewport.label}`).toEqual([]);

      const sidebarToggle = page.locator(".responsive-sidebar-mobile-toggle");
      if (viewport.width <= 960 && await sidebarToggle.isVisible()) {
        await sidebarToggle.click();
        await expect(sidebarToggle).toHaveAttribute("aria-expanded", "true");
        await expect(sidebarToggle.locator("..")).toHaveClass(/is-mobile-open/);
        await expect(page.locator(".responsive-sidebar-shell.is-mobile-open .responsive-sidebar")).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
        const openLayout = await inspectLayout();
        expect(openLayout.contentWidth, `${route} overflows with navigation open at ${viewport.label}`).toBeLessThanOrEqual(openLayout.viewportWidth + 2);
        expect(
          openLayout.clippedControls,
          `${route} has controls clipped with navigation open at ${viewport.label}; drawer transform: ${openLayout.sidebarTransform}; shell: ${openLayout.sidebarShellClass}`,
        ).toEqual([]);
      }
    });
  }
}
