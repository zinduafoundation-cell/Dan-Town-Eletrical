import { describe, expect, it } from "vitest";
import { DANTOWN_THEME, mergeEventPalette } from "./global-event-theme";

describe("global event theme palette", () => {
  it("provides all Dantown fallback tokens when no palette is stored", () => {
    expect(mergeEventPalette(null)).toEqual(DANTOWN_THEME.palette);
  });

  it("merges valid hex values without allowing invalid values", () => {
    const merged = mergeEventPalette({
      primary: "#8f1d2c",
      primary_dark: "#4f101b",
      accent: "not-a-colour",
      danger: "#9f1d2a",
    });

    expect(merged.primary).toBe("#8f1d2c");
    expect(merged.primaryDark).toBe("#4f101b");
    expect(merged.accent).toBe(DANTOWN_THEME.palette.accent);
    expect(merged.danger).toBe("#9f1d2a");
  });
});
