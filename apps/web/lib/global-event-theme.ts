import type { EventCampaign, EventTheme } from "@dantown/database";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

export type EventThemePalette = {
  primary: string;
  primaryDark: string;
  primaryLight: string;
  secondary: string;
  secondaryDark: string;
  accent: string;
  accentLight: string;
  background: string;
  surface: string;
  elevatedSurface: string;
  headingText: string;
  bodyText: string;
  mutedText: string;
  border: string;
  success: string;
  warning: string;
  danger: string;
};

export type ActiveEventTheme = {
  campaignId: string | null;
  themeId: string | null;
  slug: string;
  name: string;
  palette: EventThemePalette;
  decorations: Record<string, unknown>;
  settings: Record<string, unknown>;
};

export const DANTOWN_THEME: ActiveEventTheme = {
  campaignId: null,
  themeId: null,
  slug: "dantown-original",
  name: "Dantown Original",
  palette: {
    primary: "#0251b0",
    primaryDark: "#071a33",
    primaryLight: "#dbeaf8",
    secondary: "#ff7843",
    secondaryDark: "#c94d24",
    accent: "#d1ff42",
    accentLight: "#efffb9",
    background: "#071a33",
    surface: "#ffffff",
    elevatedSurface: "#f8fafc",
    headingText: "#071526",
    bodyText: "#334b65",
    mutedText: "#62748a",
    border: "#dbe3ec",
    success: "#16804a",
    warning: "#a15c07",
    danger: "#b42318",
  },
  decorations: {},
  settings: {},
};

const paletteKeyMap: Record<keyof EventThemePalette, string[]> = {
  primary: ["primary"], primaryDark: ["primary_dark", "primaryDark"], primaryLight: ["primary_light", "primaryLight"],
  secondary: ["secondary"], secondaryDark: ["secondary_dark", "secondaryDark"], accent: ["accent"],
  accentLight: ["accent_light", "accentLight"], background: ["background"], surface: ["surface", "card_background", "cardBackground"],
  elevatedSurface: ["elevated_surface", "elevatedSurface"], headingText: ["heading_text", "headingText"],
  bodyText: ["body_text", "bodyText"], mutedText: ["muted_text", "mutedText"], border: ["border"],
  success: ["success"], warning: ["warning"], danger: ["danger"],
};

export function mergeEventPalette(value: unknown): EventThemePalette {
  if (!value || typeof value !== "object" || Array.isArray(value)) return DANTOWN_THEME.palette;
  const source = value as Record<string, unknown>;
  const palette = { ...DANTOWN_THEME.palette };
  for (const key of Object.keys(paletteKeyMap) as (keyof EventThemePalette)[]) {
    for (const alias of paletteKeyMap[key]) {
      const candidate = source[alias];
      if (typeof candidate === "string" && /^#[0-9a-f]{6}$/i.test(candidate)) {
        palette[key] = candidate;
        break;
      }
    }
  }
  return palette;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export async function resolveActiveEventTheme(now = new Date()): Promise<ActiveEventTheme> {
  try {
    const supabase = createSupabaseServiceClient({ fetchTimeoutMs: 10_000 });
    const [{ data: campaigns, error: campaignError }, { data: themes, error: themeError }] = await Promise.all([
      supabase
        .from("event_campaigns")
        .select("id,theme_id,name,slug,status,priority,starts_at,ends_at,emergency_disabled,timezone,config")
        .eq("status", "ACTIVE")
        .eq("emergency_disabled", false)
        .order("priority", { ascending: false }),
      supabase
        .from("event_themes")
        .select("id,slug,name,palette,typography,decorations,settings,status,version")
        .eq("status", "PUBLISHED"),
    ]);

    if (campaignError || themeError) {
      console.warn("Global event theme unavailable; using Dantown Original:", campaignError?.message || themeError?.message);
      return DANTOWN_THEME;
    }

    const nowIso = now.toISOString();
    const activeCampaign = (campaigns as EventCampaign[] | null)?.find((campaign) =>
      (!campaign.starts_at || campaign.starts_at <= nowIso) &&
      (!campaign.ends_at || campaign.ends_at >= nowIso)
    );
    if (!activeCampaign) return DANTOWN_THEME;

    const theme = (themes as EventTheme[] | null)?.find((item) => item.id === activeCampaign.theme_id);
    if (!theme) return DANTOWN_THEME;

    return {
      campaignId: activeCampaign.id,
      themeId: theme.id,
      slug: theme.slug,
      name: theme.name,
      palette: mergeEventPalette(theme.palette),
      decorations: asRecord(theme.decorations),
      settings: { ...asRecord(theme.settings), ...asRecord(activeCampaign.config) },
    };
  } catch (error) {
    console.warn("Global event theme could not be resolved; using Dantown Original:", error);
    return DANTOWN_THEME;
  }
}
