import { expect, test } from "@playwright/test";

const paths = ["/", "/shop", "/categories", "/solar", "/electrical", "/contact", "/centre/login"];
const viewports = [
  { name: "mobile", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1440, height: 900 },
];

test.describe("responsive storefront smoke checks", () => {
  test.describe.configure({ mode: "serial" });
  for (const viewport of viewports) {
    test(`important routes render without horizontal overflow at ${viewport.name}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const path of paths) {
        const response = await page.goto(path, { waitUntil: "domcontentloaded" });
        expect(response?.status(), `${path} should return successfully`).toBeLessThan(400);
        await expect(page.locator("body")).not.toBeEmpty();
        const dimensions = await page.evaluate(() => ({
          clientWidth: document.documentElement.clientWidth,
          documentWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
          productCards: [...document.querySelectorAll<HTMLElement>(".product-grid")].flatMap((grid) => {
            const cards = [...grid.querySelectorAll<HTMLElement>(".store-product-card")];
            return cards.map((card) => {
              const rect = card.getBoundingClientRect();
              return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
            });
          }),
        }));
        expect(dimensions.documentWidth, `${path} should fit the viewport`).toBeLessThanOrEqual(dimensions.clientWidth + 2);
        for (let index = 0; index < dimensions.productCards.length; index += 1) {
          for (let nextIndex = index + 1; nextIndex < dimensions.productCards.length; nextIndex += 1) {
            const first = dimensions.productCards[index];
            const second = dimensions.productCards[nextIndex];
            const overlapX = Math.min(first.right, second.right) - Math.max(first.left, second.left);
            const overlapY = Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top);
            expect(overlapX > 2 && overlapY > 2, `${path} product cards ${index} and ${nextIndex} must not overlap`).toBe(false);
          }
        }
      }
    });
  }
});
