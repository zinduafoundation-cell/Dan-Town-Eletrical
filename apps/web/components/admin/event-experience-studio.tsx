"use client";

import { useEffect, useState } from "react";

type Theme = {
  id: string;
  slug: string;
  name: string;
  description: string;
  template_key: string;
  palette: Record<string, string>;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  version: number;
};

type Campaign = {
  id: string;
  theme_id: string;
  name: string;
  slug: string;
  status: "DRAFT" | "SCHEDULED" | "ACTIVE" | "PAUSED" | "EXPIRED" | "ARCHIVED";
  priority: number;
  starts_at: string | null;
  ends_at: string | null;
  emergency_disabled: boolean;
};

const palettePresets: Record<string, Record<string, string>> = {
  Dantown: {
    primary: "#0251b0", primaryDark: "#071a33", primaryLight: "#dbeaf8", secondary: "#ff7843", secondaryDark: "#c94d24",
    accent: "#d1ff42", accentLight: "#efffb9", background: "#071a33", surface: "#ffffff", elevatedSurface: "#f8fafc",
    headingText: "#071526", bodyText: "#334b65", mutedText: "#62748a", border: "#dbe3ec", success: "#16804a", warning: "#a15c07", danger: "#b42318",
  },
  Christmas: {
    primary: "#8f1d2c", primaryDark: "#4f101b", primaryLight: "#ffdbe0", secondary: "#f2b84b", secondaryDark: "#9a6817",
    accent: "#2f7d4a", accentLight: "#d7eddf", background: "#f7f2e8", surface: "#fffdf7", elevatedSurface: "#ffffff",
    headingText: "#4f101b", bodyText: "#4d3f3a", mutedText: "#786c66", border: "#ddd3c4", success: "#2f7d4a", warning: "#a15c07", danger: "#9f1d2a",
  },
  "Black Friday": {
    primary: "#111111", primaryDark: "#050505", primaryLight: "#f1f1f1", secondary: "#ff5a1f", secondaryDark: "#a92f09",
    accent: "#ffcc18", accentLight: "#fff2ad", background: "#0b0b0b", surface: "#ffffff", elevatedSurface: "#f4f4f4",
    headingText: "#111111", bodyText: "#303030", mutedText: "#6b6b6b", border: "#d8d8d8", success: "#16804a", warning: "#b45309", danger: "#c81e1e",
  },
};

const nav = ["Overview", "Event Library", "Palette Studio", "AI Director", "Decorations", "Banners", "Promotions", "Content", "Scheduler", "Preview", "Analytics", "History", "Settings"];

export function EventExperienceStudio() {
  const [themes, setThemes] = useState<Theme[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [activeNav, setActiveNav] = useState("Overview");
  const [preset, setPreset] = useState("Christmas");
  const [name, setName] = useState("Dantown Christmas");
  const [slug, setSlug] = useState("dantown-christmas");
  const [palette, setPalette] = useState(palettePresets.Christmas);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function load(signal?: AbortSignal) {
    const response = await fetch("/api/admin/event-themes", { cache: "no-store", signal });
    const result = await response.json() as { data?: { themes: Theme[]; campaigns: Campaign[] }; error?: string };
    if (!response.ok) throw new Error(result.error ?? "Unable to load event themes.");
    if (signal?.aborted) return;
    setThemes(result.data?.themes ?? []);
    setCampaigns(result.data?.campaigns ?? []);
  }

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void load(controller.signal).catch((error) => {
        if (!controller.signal.aborted) {
          setMessage(error instanceof Error ? error.message : "Unable to load Event Experience.");
        }
      });
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, []);

  function applyPreset(nextPreset: string) {
    setPreset(nextPreset);
    setPalette(palettePresets[nextPreset]);
  }

  async function createDraft() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/event-themes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, slug, description: "A complete Dantown global event experience.", templateKey: preset.toLowerCase().replaceAll(" ", "-"), palette }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Unable to create event draft.");
      setMessage("Draft created. Preview and approve it before activation.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to create event draft.");
    } finally {
      setBusy(false);
    }
  }

  async function action(campaignId: string, actionName: "ACTIVATE" | "PAUSE" | "RESUME" | "END" | "EMERGENCY_DISABLE" | "RESTORE_ORIGINAL") {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/event-themes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId, action: actionName }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Event action failed.");
      setMessage(actionName === "RESTORE_ORIGINAL" ? "Original Dantown theme restored." : `Campaign ${actionName.toLowerCase().replaceAll("_", " ")} completed.`);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Event action failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="event-experience-studio">
      <aside className="event-studio-nav" aria-label="Event experience sections">
        <p className="eyebrow">Experience engine</p>
        {nav.map((item) => <button key={item} type="button" className={activeNav === item ? "is-active" : ""} onClick={() => setActiveNav(item)}>{item}</button>)}
      </aside>

      <div className="event-studio-main">
        <header className="event-studio-header">
          <div>
            <p className="eyebrow">Global event control</p>
            <h2>{activeNav}</h2>
          </div>
          <button type="button" className="button button-secondary" onClick={() => void action(campaigns.find((item) => item.status === "ACTIVE")?.id ?? "00000000-0000-0000-0000-000000000000", "RESTORE_ORIGINAL")} disabled={busy || !campaigns.some((item) => item.status === "ACTIVE")}>Restore original theme</button>
        </header>

        {message && <p className="event-studio-message">{message}</p>}

        {activeNav === "Overview" && (
          <section className="event-studio-grid">
            <article className="event-studio-panel event-studio-status">
              <span className="event-status-dot" />
              <div><small>System theme</small><strong>{campaigns.find((item) => item.status === "ACTIVE")?.name ?? "Dantown Original"}</strong></div>
            </article>
            <article className="event-studio-panel"><small>Themes</small><strong>{themes.length}</strong></article>
            <article className="event-studio-panel"><small>Campaigns</small><strong>{campaigns.length}</strong></article>
            <article className="event-studio-panel"><small>Active event</small><strong>{campaigns.filter((item) => item.status === "ACTIVE").length}</strong></article>
          </section>
        )}

        {(activeNav === "Palette Studio" || activeNav === "Event Library") && (
          <section className="event-studio-panel">
            <div className="event-preset-row">
              {Object.keys(palettePresets).map((item) => <button type="button" key={item} className={preset === item ? "is-active" : ""} onClick={() => applyPreset(item)}>{item}</button>)}
            </div>
            <div className="event-form-grid">
              <label>Event name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
              <label>Unique slug<input value={slug} onChange={(event) => setSlug(event.target.value)} /></label>
            </div>
            <div className="event-palette-grid">
              {Object.entries(palette).map(([key, value]) => (
                <label key={key}><span>{key.replace(/([A-Z])/g, " $1")}</span><input type="color" value={value} onChange={(event) => setPalette((current) => ({ ...current, [key]: event.target.value }))} /><code>{value}</code></label>
              ))}
            </div>
            <button type="button" className="button button-primary" onClick={() => void createDraft()} disabled={busy}>Create draft experience</button>
          </section>
        )}

        {activeNav !== "Overview" && activeNav !== "Palette Studio" && activeNav !== "Event Library" && (
          <section className="event-studio-panel event-placeholder">
            <p className="eyebrow">Built into the global engine</p>
            <h3>{activeNav}</h3>
            <p>This workspace is ready for its dedicated campaign controls. Theme drafts and lifecycle actions below remain available in the Overview and Palette Studio.</p>
          </section>
        )}

        <section className="event-campaign-list">
          <div className="event-section-heading"><div><p className="eyebrow">Campaign lifecycle</p><h3>Published experiences</h3></div></div>
          {campaigns.map((campaign) => {
            const theme = themes.find((item) => item.id === campaign.theme_id);
            return (
              <article className="event-campaign-row" key={campaign.id}>
                <div className="event-campaign-copy"><small>{theme?.template_key ?? "Custom event"}</small><strong>{campaign.name}</strong><span>{campaign.status}{campaign.emergency_disabled ? " · Emergency disabled" : ""}</span></div>
                <div className="event-campaign-actions">
                  {campaign.status !== "ACTIVE" && <button type="button" className="button button-primary" disabled={busy} onClick={() => void action(campaign.id, "ACTIVATE")}>Activate</button>}
                  {campaign.status === "ACTIVE" && <button type="button" className="button button-secondary" disabled={busy} onClick={() => void action(campaign.id, "PAUSE")}>Pause</button>}
                  {campaign.status === "PAUSED" && <button type="button" className="button button-secondary" disabled={busy} onClick={() => void action(campaign.id, "RESUME")}>Resume</button>}
                  {campaign.status === "ACTIVE" && <button type="button" className="event-danger-button" disabled={busy} onClick={() => void action(campaign.id, "EMERGENCY_DISABLE")}>Emergency disable</button>}
                </div>
              </article>
            );
          })}
        </section>
      </div>
    </div>
  );
}
