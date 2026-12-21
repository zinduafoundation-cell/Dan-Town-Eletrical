import { describe, expect, it } from "vitest";
import { resolveCatalogueLineItems, type CatalogueProductPrice } from "./catalogue-line-items";

const activeProduct: CatalogueProductPrice = {
  id: "product-1",
  name: "Approved product",
  sku: "SKU-1",
  retail_price: 1250,
  is_active: true,
  status: "ACTIVE",
};

describe("resolveCatalogueLineItems", () => {
  it("uses the current catalogue identity and retail price instead of submitted values", () => {
    expect(resolveCatalogueLineItems([
      { productId: activeProduct.id, name: "Forged name", sku: "FORGED", quantity: 2, unitPrice: 1 },
    ], [activeProduct])).toEqual([
      { productId: activeProduct.id, name: "Approved product", sku: "SKU-1", quantity: 2, unitPrice: 1250 },
    ]);
  });

  it("preserves explicitly entered service lines", () => {
    const serviceLine = { productId: null, name: "Installation", sku: null, quantity: 1, unitPrice: 500 };
    expect(resolveCatalogueLineItems([serviceLine], [])).toEqual([serviceLine]);
  });

  it("rejects deleted, inactive, or unpublished products", () => {
    expect(() => resolveCatalogueLineItems([
      { productId: "missing", name: "Old product", sku: null, quantity: 1, unitPrice: 0 },
    ], [])).toThrow(/no longer active/);
    expect(() => resolveCatalogueLineItems([
      { productId: activeProduct.id, name: "Old product", sku: null, quantity: 1, unitPrice: 0 },
    ], [{ ...activeProduct, is_active: false }])).toThrow(/no longer active/);
    expect(() => resolveCatalogueLineItems([
      { productId: activeProduct.id, name: "Old product", sku: null, quantity: 1, unitPrice: 0 },
    ], [{ ...activeProduct, status: "DRAFT" }])).toThrow(/no longer active/);
  });
});
