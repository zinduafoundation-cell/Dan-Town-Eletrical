"use client";

import Image from "next/image";
import { ArrowLeft, ArrowRight, Check, Lightbulb, ShieldCheck, Sun, X, Zap, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import "@/app/styles/opening-experience.css";

const SPLASH_SESSION_KEY = "dantown-splash-seen-v2";
const ONBOARDING_KEY = "dantown-onboarding-complete-v2";

export type OpeningPhase = "hidden" | "splash" | "onboarding";

type OpeningState = {
  hasSeenSplash: boolean;
  hasCompletedOnboarding: boolean;
  requestedIntroduction: boolean;
};

export function getInitialOpeningPhase({
  hasSeenSplash,
  hasCompletedOnboarding,
  requestedIntroduction
}: OpeningState): OpeningPhase {
  if (requestedIntroduction) return "onboarding";
  if (!hasSeenSplash) return "splash";
  return hasCompletedOnboarding ? "hidden" : "onboarding";
}

const slides: Array<{
  eyebrow: string;
  title: string;
  copy: string;
  image: string;
  imageAlt: string;
  icon: LucideIcon;
  highlights: string[];
}> = [
  {
    eyebrow: "Dantown Electrical",
    title: "Powering homes. Empowering lives.",
    copy: "Find dependable electrical and solar essentials for the work that matters at home, on site, and in business.",
    image: "/images/categories/solar.jpg",
    imageAlt: "Solar panels representing Dantown solar solutions",
    icon: Sun,
    highlights: ["Solar systems", "Electrical essentials", "Lighting"]
  },
  {
    eyebrow: "One trusted catalogue",
    title: "Your power solutions, all in one place.",
    copy: "Explore products and practical services without having to piece together a solution from different suppliers.",
    image: "/images/categories/electrical.jpg",
    imageAlt: "Electrical products representing Dantown electrical solutions",
    icon: Lightbulb,
    highlights: ["Solar products", "Security", "Installation services"]
  },
  {
    eyebrow: "Here when it counts",
    title: "Your complete power partner.",
    copy: "Shop, request a quotation, follow orders, and get support from one clear Dantown experience.",
    image: "/images/categories/services.jpg",
    imageAlt: "Electrical service work representing Dantown support",
    icon: ShieldCheck,
    highlights: ["Orders & quotations", "Project support", "Customer care"]
  }
];

function clearIntroductionQuery() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("intro")) return;
  url.searchParams.delete("intro");
  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
}

export function DantownOpeningExperience() {
  const [phase, setPhase] = useState<OpeningPhase>("hidden");
  const [slide, setSlide] = useState(0);
  const initialTimer = useRef<number | null>(null);
  const splashTimer = useRef<number | null>(null);

  useEffect(() => {
    const requestedIntroduction = new URLSearchParams(window.location.search).get("intro") === "1";
    const hasSeenSplash = window.sessionStorage.getItem(SPLASH_SESSION_KEY) === "true";
    const hasCompletedOnboarding = window.localStorage.getItem(ONBOARDING_KEY) === "true";
    const nextPhase = getInitialOpeningPhase({ hasSeenSplash, hasCompletedOnboarding, requestedIntroduction });

    initialTimer.current = window.setTimeout(() => {
      if (nextPhase !== "splash") {
        setPhase(nextPhase);
        return;
      }

      window.sessionStorage.setItem(SPLASH_SESSION_KEY, "true");
      setPhase("splash");
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      splashTimer.current = window.setTimeout(() => {
        setPhase(hasCompletedOnboarding ? "hidden" : "onboarding");
      }, reducedMotion ? 120 : 1350);
    }, 0);

    return () => {
      if (initialTimer.current !== null) window.clearTimeout(initialTimer.current);
      if (splashTimer.current !== null) window.clearTimeout(splashTimer.current);
    };
  }, []);

  function completeIntroduction() {
    window.localStorage.setItem(ONBOARDING_KEY, "true");
    clearIntroductionQuery();
    setPhase("hidden");
  }

  function skipSplash() {
    if (splashTimer.current !== null) window.clearTimeout(splashTimer.current);
    const hasCompletedOnboarding = window.localStorage.getItem(ONBOARDING_KEY) === "true";
    setPhase(hasCompletedOnboarding ? "hidden" : "onboarding");
  }

  if (phase === "hidden") return null;

  if (phase === "splash") {
    return (
      <section className="dantown-opening dantown-splash" aria-label="Opening Dantown Electrical" role="status">
        <button className="dantown-opening-dismiss" type="button" onClick={skipSplash}>Skip animation</button>
        <div className="dantown-splash-grid" aria-hidden="true" />
        <div className="dantown-splash-content">
          <span className="dantown-splash-orbit"><span /></span>
          <Image className="dantown-splash-logo" src="/dantown-mark.svg" alt="Dantown Electrical" width={88} height={88} priority />
          <p>DANTOWN ELECTRICAL</p>
          <strong>Powering Kitale, one home at a time.</strong>
          <span className="dantown-splash-line"><Zap size={14} aria-hidden="true" /> Connecting your power solutions</span>
        </div>
      </section>
    );
  }

  const currentSlide = slides[slide];
  const Icon = currentSlide.icon;
  const isLastSlide = slide === slides.length - 1;

  return (
    <section className="dantown-opening dantown-onboarding" aria-labelledby="dantown-onboarding-title" role="dialog" aria-modal="true">
      <div className="dantown-onboarding-card">
        <button className="dantown-onboarding-skip" type="button" onClick={completeIntroduction}><X size={16} aria-hidden="true" /> Skip for now</button>
        <div className="dantown-onboarding-visual">
          <Image key={currentSlide.image} src={currentSlide.image} alt={currentSlide.imageAlt} fill priority sizes="(max-width: 720px) 100vw, 44vw" />
          <div className="dantown-onboarding-visual-overlay" />
          <span className="dantown-onboarding-visual-mark"><Icon size={23} aria-hidden="true" /></span>
          <span className="dantown-onboarding-visual-copy">DANTOWN<br />ELECTRICAL</span>
        </div>
        <div className="dantown-onboarding-content">
          <p className="dantown-onboarding-kicker">{currentSlide.eyebrow}</p>
          <h1 id="dantown-onboarding-title">{currentSlide.title}</h1>
          <p className="dantown-onboarding-copy">{currentSlide.copy}</p>
          <ul className="dantown-onboarding-highlights">
            {currentSlide.highlights.map((highlight) => <li key={highlight}><Check size={15} aria-hidden="true" /> {highlight}</li>)}
          </ul>
          <div className="dantown-onboarding-footer">
            <div className="dantown-onboarding-progress" aria-label={`Introduction slide ${slide + 1} of ${slides.length}`}>
              {slides.map((item, index) => <span className={index === slide ? "is-active" : undefined} key={item.title} />)}
            </div>
            <div className="dantown-onboarding-actions">
              {slide > 0 && <button className="dantown-onboarding-back" type="button" onClick={() => setSlide((current) => current - 1)}><ArrowLeft size={16} aria-hidden="true" /> Back</button>}
              <button className="dantown-onboarding-next" type="button" onClick={() => isLastSlide ? completeIntroduction() : setSlide((current) => current + 1)}>
                {isLastSlide ? "Get started" : "Next"} {isLastSlide ? <Check size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
