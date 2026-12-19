"use client";

import Link from "next/link";
import { Gift, X } from "lucide-react";
import { useState } from "react";

const DISMISSED_KEY = "dantown-christmas-campaign-dismissed-v1";

export function ChristmasCampaignModal() {
  const [open, setOpen] = useState(() => {
    if (typeof window === "undefined") return false;
    const now = new Date();
    const isChristmasSeason = now.getMonth() === 11;
    const dismissed = window.localStorage.getItem(DISMISSED_KEY) === "true";
    return isChristmasSeason && !dismissed;
  });

  function dismiss() {
    window.localStorage.setItem(DISMISSED_KEY, "true");
    setOpen(false);
  }

  if (!open) return null;

  return (
    <div className="christmas-campaign-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) dismiss();
    }}>
      <section className="christmas-campaign-modal" role="dialog" aria-modal="true" aria-labelledby="christmas-campaign-title">
        <button type="button" className="christmas-campaign-close" onClick={dismiss} aria-label="Close Christmas offers">
          <X size={18} />
        </button>
        <div className="christmas-campaign-icon" aria-hidden="true">
          <Gift size={28} />
        </div>
        <p className="eyebrow">Christmas at Dantown</p>
        <h2 id="christmas-campaign-title">Power every celebration.</h2>
        <p>Explore electrical, lighting, solar, and backup-power essentials for the festive season.</p>
        <div className="christmas-campaign-actions">
          <Link href="/deals" className="button button-primary" onClick={dismiss}>Shop Christmas deals</Link>
          <button type="button" className="button button-secondary" onClick={dismiss}>Maybe later</button>
        </div>
      </section>
    </div>
  );
}
