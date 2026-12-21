export type CatalogueProductPrice = {
  id: string;
  name: string;
  sku: string;
  retail_price: number;
  is_active: boolean;
  status: string;
};

export type BusinessLineInput = {
  productId?: string | null;
  name: string;
  sku: string | null;
  quantity: number;
  unitPrice: number;
};

export function resolveCatalogueLineItems<T extends BusinessLineInput>(
  lines: T[],
  products: CatalogueProductPrice[],
): T[] {
  const productsById = new Map(products.map((product) => [product.id, product]));
  return lines.map((line) => {
    if (!line.productId) return line;
    const product = productsById.get(line.productId);
    if (!product || !product.is_active || product.status !== "ACTIVE") {
      throw new Error("A selected catalogue product is no longer active. Search and select it again.");
    }
    return {
      ...line,
      name: product.name,
      sku: product.sku,
      unitPrice: Number(product.retail_price),
    };
  });
}
