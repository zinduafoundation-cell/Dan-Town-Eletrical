import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { HomeCampaign } from "@/lib/homepage-campaigns";
import { HomepageCampaignCarousel } from "./homepage-campaign-carousel";

describe("homepage campaign carousel", () => {
  it("shows uploaded banner images and promotion links in a five-slide carousel", () => {
    const campaigns: HomeCampaign[] = Array.from({ length: 6 }, (_, index) => ({
      id: `campaign-${index + 1}`,
      title: `Promotion ${index + 1}`,
      description: `Details for promotion ${index + 1}`,
      badge: "Special offer",
      image_url: `https://images.example/promotion-${index + 1}.jpg`,
      mobile_image_url: `https://images.example/mobile-${index + 1}.jpg`,
      cta_label: "Shop this offer",
      destination_url: `/deals/promotion-${index + 1}`,
    }));

    const markup = renderToStaticMarkup(
      createElement(HomepageCampaignCarousel, { campaigns }),
    );

    expect(markup).toContain('aria-roledescription="carousel"');
    expect(markup).toContain('srcSet="https://images.example/mobile-1.jpg"');
    expect(markup).toContain('src="https://images.example/promotion-1.jpg"');
    expect(markup).toContain('href="/deals/promotion-1"');
    expect(markup.match(/aria-label="Show promotion/g)).toHaveLength(5);
    expect(markup).not.toContain("Promotion 6");
  });
});
