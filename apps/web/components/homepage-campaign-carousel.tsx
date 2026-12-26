"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import type { HomeCampaign } from "@/lib/homepage-campaigns";

export function HomepageCampaignCarousel({ campaigns }: { campaigns: HomeCampaign[] }) {
  const slides = campaigns.slice(0, 5);
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(true);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setReducedMotion(preference.matches);
    updatePreference();
    preference.addEventListener("change", updatePreference);
    return () => preference.removeEventListener("change", updatePreference);
  }, []);

  useEffect(() => {
    if (slides.length < 2 || paused || reducedMotion) return;
    const timer = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % slides.length);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [paused, reducedMotion, slides.length]);

  const selectedIndex = slides.length ? activeIndex % slides.length : 0;
  const campaign = slides[selectedIndex];
  if (!campaign?.image_url) return null;

  return (
    <section
      className="dantown-home-hero dantown-home-hero--carousel"
      role="region"
      aria-label="Featured promotions"
      aria-roledescription="carousel"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(event) => {
        const nextTarget = event.relatedTarget;
        if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) setPaused(false);
      }}
    >
      <div className="dantown-home-hero-carousel-image" key={campaign.id}>
        <picture>
          {campaign.mobile_image_url && (
            <source media="(max-width: 640px)" srcSet={campaign.mobile_image_url} />
          )}
          <Image
            src={campaign.image_url}
            alt={campaign.title}
            fill
            sizes="100vw"
            priority={selectedIndex === 0}
            unoptimized
          />
        </picture>
      </div>
      <div className="dantown-home-hero-copy">
        <p className="eyebrow">{campaign.badge}</p>
        <h1>{campaign.title}</h1>
        {campaign.description && <p>{campaign.description}</p>}
        <div className="dantown-home-hero-actions">
          <Link href={campaign.destination_url} className="button button-primary">
            {campaign.cta_label} <ArrowRight size={15} />
          </Link>
          <Link href="/shop" className="text-link">Browse catalogue <ChevronRight size={15} /></Link>
        </div>
      </div>
      {slides.length > 1 && (
        <div className="dantown-home-hero-carousel-controls" role="group" aria-label="Promotion slides">
          <button
            type="button"
            aria-label="Previous promotion"
            onClick={() => setActiveIndex((current) => (current - 1 + slides.length) % slides.length)}
          >
            <ChevronLeft size={18} />
          </button>
          <div className="dantown-home-hero-carousel-dots">
            {slides.map((slide, index) => (
              <button
                type="button"
                key={slide.id}
                className={index === selectedIndex ? "is-active" : ""}
                aria-label={`Show promotion ${index + 1}: ${slide.title}`}
                aria-current={index === selectedIndex ? "true" : undefined}
                onClick={() => setActiveIndex(index)}
              />
            ))}
          </div>
          <span>{selectedIndex + 1} / {slides.length}</span>
          <button
            type="button"
            aria-label="Next promotion"
            onClick={() => setActiveIndex((current) => (current + 1) % slides.length)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
    </section>
  );
}
