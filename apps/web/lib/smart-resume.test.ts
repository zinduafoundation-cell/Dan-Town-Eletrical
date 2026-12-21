import { describe, expect, it } from "vitest";
import { isSmartResumePath, parseSmartResumeSnapshot, SMART_RESUME_TTL_MS } from "./smart-resume";

describe("smart resume", () => {
  it("allows only public shopping and discovery routes", () => {
    expect(isSmartResumePath("/products/solar-inverter")).toBe(true);
    expect(isSmartResumePath("/categories/lighting")).toBe(true);
    expect(isSmartResumePath("/account/orders")).toBe(false);
    expect(isSmartResumePath("/payment?token=private")).toBe(false);
  });

  it("accepts valid snapshots for up to seven days", () => {
    const now = 1_800_000_000_000;
    const pathname = "/products/solar-inverter";

    expect(parseSmartResumeSnapshot(JSON.stringify({ pathname, savedAt: now - SMART_RESUME_TTL_MS }), now))
      .toEqual({ pathname, savedAt: now - SMART_RESUME_TTL_MS });
    expect(parseSmartResumeSnapshot(JSON.stringify({ pathname, savedAt: now - SMART_RESUME_TTL_MS - 1 }), now))
      .toBeNull();
    expect(parseSmartResumeSnapshot(JSON.stringify({ pathname: "/account", savedAt: now }), now))
      .toBeNull();
  });
});
