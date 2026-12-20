"use client";

import { useEffect, type ReactNode } from "react";
import type { ActiveEventTheme } from "@/lib/global-event-theme";

export function GlobalEventThemeProvider({ theme, children }: { theme: ActiveEventTheme; children: ReactNode }) {
  useEffect(() => {
    const root = document.documentElement;
    const variables: Record<string, string> = {
      "--color-brand-primary": theme.palette.primary,
      "--color-brand-secondary": theme.palette.primaryDark,
      "--color-brand-accent": theme.palette.accent,
      "--color-primary": theme.palette.primary,
      "--color-primary-dark": theme.palette.primaryDark,
      "--color-primary-light": theme.palette.primaryLight,
      "--color-secondary": theme.palette.secondary,
      "--color-secondary-dark": theme.palette.secondaryDark,
      "--color-accent": theme.palette.accent,
      "--color-accent-light": theme.palette.accentLight,
      "--color-background": theme.palette.background,
      "--color-surface": theme.palette.surface,
      "--color-surface-elevated": theme.palette.elevatedSurface,
      "--color-text-primary": theme.palette.headingText,
      "--color-text-secondary": theme.palette.bodyText,
      "--color-text-muted": theme.palette.mutedText,
      "--color-border": theme.palette.border,
      "--color-success": theme.palette.success,
      "--color-warning": theme.palette.warning,
      "--color-danger": theme.palette.danger,
      "--color-focus": theme.palette.accent,
      "--primary": theme.palette.primary,
      "--primary-dark": theme.palette.primaryDark,
      "--primary-light": theme.palette.primaryLight,
      "--secondary": theme.palette.secondary,
      "--accent": theme.palette.accent,
      "--paper": theme.palette.background,
      "--white": theme.palette.surface,
      "--green": theme.palette.primary,
      "--lime": theme.palette.accent,
      "--coral": theme.palette.secondary,
      "--line": theme.palette.border,
      "--ink": theme.palette.headingText,
    };

    root.dataset.eventTheme = theme.slug;
    root.dataset.eventName = theme.name;
    root.style.colorScheme = "light";
    for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);

    return () => {
      root.removeAttribute("data-event-theme");
      root.removeAttribute("data-event-name");
      root.removeAttribute("style");
    };
  }, [theme]);

  return <>{children}</>;
}
