import { describe, expect, it } from "vitest";
import { getProductSearchTerms, scoreProductMatch } from "./product-search";

const product = {
  name: "Copper Electrical Cable 2.5mm",
  sku: "CAB-25-CU",
  short_description: "Twin and earth cable",
  brandName: "Dantown",
  categoryName: "Electrical Cables",
  tags: ["wire", "copper conductor"],
};

describe("scoreProductMatch", () => {
  it("normalizes specifications while omitting stop words and duplicate terms", () => {
    expect(getProductSearchTerms("10W LED bulb for 10W lighting")).toEqual(["10w", "led", "bulb", "lighting"]);
  });

  it("caps search terms to keep candidate queries bounded", () => {
    expect(getProductSearchTerms("one two three four five six seven eight nine")).toHaveLength(8);
  });

  it("matches product identity and catalogue terms", () => {
    expect(scoreProductMatch(product, "Copper Electrical Cable 2.5mm")).toBe(1);
    expect(scoreProductMatch({ ...product, tags: [] }, "copper wire")).toBeGreaterThanOrEqual(0.82);
  });

  it("recognizes exact barcodes and manufacturer model numbers", () => {
    const identifiedProduct = {
      ...product,
      barcode: "1234567890",
      manufacturer_part_number: "MOD-25-CU",
    };
    expect(scoreProductMatch(identifiedProduct, "1234567890")).toBe(1);
    expect(scoreProductMatch(identifiedProduct, "MOD-25-CU")).toBe(1);
  });

  it("tolerates a single-character spelling error without turning it into an exact match", () => {
    expect(scoreProductMatch({ ...product, name: "20A Light Switch", sku: "SW-20A" }, "light swith")).toBeGreaterThan(0.5);
    expect(scoreProductMatch({ ...product, name: "20A Light Switch", sku: "SW-20A" }, "light swith")).toBeLessThan(1);
  });

  it("matches common plural trade terms", () => {
    expect(scoreProductMatch({ ...product, name: "20A Light Switch", sku: "SW-20A" }, "switches")).toBeGreaterThan(0.8);
    expect(scoreProductMatch({ ...product, name: "12V Battery", sku: "BAT-12V" }, "batteries")).toBeGreaterThan(0.8);
  });

  it("does not match unrelated terms", () => {
    expect(scoreProductMatch(product, "solar battery")).toBe(0);
  });
});
