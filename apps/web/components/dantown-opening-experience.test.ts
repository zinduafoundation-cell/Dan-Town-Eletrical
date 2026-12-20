import { describe, expect, it } from "vitest";
import { getInitialOpeningPhase } from "./dantown-opening-experience";

describe("getInitialOpeningPhase", () => {
  it("shows the lightweight splash on a new browser session", () => {
    expect(getInitialOpeningPhase({ hasSeenSplash: false, hasCompletedOnboarding: true, requestedIntroduction: false })).toBe("splash");
  });

  it("continues an incomplete first-time introduction after the splash has been seen", () => {
    expect(getInitialOpeningPhase({ hasSeenSplash: true, hasCompletedOnboarding: false, requestedIntroduction: false })).toBe("onboarding");
  });

  it("only replays the introduction when the customer explicitly requests it", () => {
    expect(getInitialOpeningPhase({ hasSeenSplash: true, hasCompletedOnboarding: true, requestedIntroduction: false })).toBe("hidden");
    expect(getInitialOpeningPhase({ hasSeenSplash: true, hasCompletedOnboarding: true, requestedIntroduction: true })).toBe("onboarding");
  });
});
