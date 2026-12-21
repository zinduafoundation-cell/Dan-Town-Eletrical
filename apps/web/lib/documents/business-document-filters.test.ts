import { describe, expect, it } from "vitest";
import { parseBusinessDocumentDateRange, parseBusinessDocumentSortOrder } from "./business-document-filters";

describe("business document filters", () => {
  it("accepts valid inclusive issue-date ranges", () => {
    expect(parseBusinessDocumentDateRange("2026-12-01", "2026-12-21")).toEqual({
      ok: true,
      from: "2026-12-01",
      to: "2026-12-21",
    });
  });

  it("rejects malformed or reversed date ranges", () => {
    expect(parseBusinessDocumentDateRange("2026-02-30", "")).toMatchObject({ ok: false });
    expect(parseBusinessDocumentDateRange("2026-12-22", "2026-12-21")).toMatchObject({ ok: false });
  });

  it("accepts only supported sort orders", () => {
    expect(parseBusinessDocumentSortOrder("oldest")).toBe("oldest");
    expect(parseBusinessDocumentSortOrder("newest")).toBe("newest");
    expect(parseBusinessDocumentSortOrder("random")).toBeNull();
  });
});
