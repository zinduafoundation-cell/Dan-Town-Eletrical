import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@dantown/database";
import { getProductSearchTerms, scoreProductMatch } from "./product-search";

export type SmartMatchStatus =
  | "AVAILABLE"
  | "PARTIALLY_AVAILABLE"
  | "OUT_OF_STOCK"
  | "NOT_FOUND"
  | "ALTERNATIVE_AVAILABLE";

export type SmartMatchProduct = {
  id: string;
  name: string;
  sku: string;
  slug: string;
  retailPrice: number;
  imageUrl: string | null;
  brandName: string | null;
  categoryName: string | null;
  availableQuantity: number;
};

export type SmartMatchResult = {
  requestedName: string;
  requestedQuantity: number;
  status: SmartMatchStatus;
  confidence: number;
  product: SmartMatchProduct | null;
  alternatives: SmartMatchProduct[];
};

export type SmartMatchRequest = { requestedName: string; requestedQuantity: number };

const maxRequestsPerBatch = 25;
const candidateLimit = 100;
const candidateSearchFields = ["name", "sku", "barcode", "manufacturer_part_number", "internal_code", "short_description"] as const;

async function findProductCandidates(
  client: SupabaseClient<Database>,
  terms: string[],
) {
  if (!terms.length) return [];

  const filters = terms.flatMap((term) =>
    candidateSearchFields.map((field) => `${field}.ilike.%${term}%`),
  );
  const [productsResult, brandsResult] = await Promise.all([
    client
      .from("products")
      .select("id,name,sku,barcode,manufacturer_part_number,internal_code,slug,retail_price,short_description,brand_id,category_id,tags")
      .eq("is_active", true)
      .eq("status", "ACTIVE")
      .or(filters.join(","))
      .order("id", { ascending: true })
      .limit(candidateLimit),
    client.from("brands")
      .select("id")
      .or(terms.map((term) => `name.ilike.%${term}%`).join(","))
      .limit(10),
  ]);
  if (productsResult.error || brandsResult.error) {
    const error = productsResult.error ?? brandsResult.error;
    console.error("Smart Match candidate search failed:", error?.message);
    throw new Error("Dantown product catalogue is temporarily unavailable.");
  }
  const brandIds = (brandsResult.data ?? []).map(({ id }) => id);
  const { data: brandedProducts, error: brandedProductsError } = brandIds.length
    ? await client.from("products")
      .select("id,name,sku,barcode,manufacturer_part_number,internal_code,slug,retail_price,short_description,brand_id,category_id,tags")
      .eq("is_active", true)
      .eq("status", "ACTIVE")
      .in("brand_id", brandIds)
      .order("id", { ascending: true })
      .limit(candidateLimit)
    : { data: [], error: null };
  if (brandedProductsError) {
    console.error("Smart Match brand search failed:", brandedProductsError.message);
    throw new Error("Dantown product catalogue is temporarily unavailable.");
  }
  return [...new Map(
    [...(productsResult.data ?? []), ...(brandedProducts ?? [])].map((product) => [product.id, product]),
  ).values()];
}

async function mapWithConcurrency<T, R>(
  values: T[],
  concurrency: number,
  mapper: (value: T) => Promise<R>,
) {
  const results: R[] = [];
  for (let index = 0; index < values.length; index += concurrency) {
    results.push(...await Promise.all(values.slice(index, index + concurrency).map(mapper)));
  }
  return results;
}

export async function matchCatalogItems(
  client: SupabaseClient<Database>,
  requests: SmartMatchRequest[],
): Promise<SmartMatchResult[]> {
  if (!requests.length) return [];
  if (requests.length > maxRequestsPerBatch) {
    throw new Error(`Smart Match supports up to ${maxRequestsPerBatch} products per batch.`);
  }

  const searchGroups = new Map<string, string[]>();
  for (const request of requests) {
    const terms = getProductSearchTerms(request.requestedName);
    const key = terms.join(" ");
    if (!searchGroups.has(key)) searchGroups.set(key, terms);
  }

  const candidateGroups = await mapWithConcurrency(
    [...searchGroups.entries()],
    5,
    async ([key, terms]) => [key, await findProductCandidates(client, terms)] as const,
  );
  const candidatesBySearch = new Map(candidateGroups);
  const rowsById = new Map(
    candidateGroups.flatMap(([, products]) => products.map((product) => [product.id, product] as const)),
  );
  const rows = [...rowsById.values()];

  if (!rows.length) return requests.map(({ requestedName, requestedQuantity }) => ({
    requestedName,
    requestedQuantity,
    status: "NOT_FOUND",
    confidence: 0,
    product: null,
    alternatives: [],
  }));

  const brandIds = [...new Set(rows.flatMap((row) => row.brand_id ? [row.brand_id] : []))];
  const categoryIds = [...new Set(rows.flatMap((row) => row.category_id ? [row.category_id] : []))];
  const [brandsResult, categoriesResult] = await Promise.all([
    brandIds.length ? client.from("brands").select("id,name").in("id", brandIds) : Promise.resolve({ data: [], error: null }),
    categoryIds.length ? client.from("categories").select("id,name").in("id", categoryIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (brandsResult.error || categoriesResult.error) {
    const failingQuery = brandsResult.error
      ?? categoriesResult.error;
    console.error("Smart Match catalogue query failed:", failingQuery?.message);
    throw new Error("Dantown catalogue availability is temporarily unavailable.");
  }

  const brands = new Map((brandsResult.data ?? []).map((brand) => [brand.id, brand.name]));
  const categories = new Map((categoriesResult.data ?? []).map((category) => [category.id, category.name]));

  const catalog = rows.map((row) => {
    const brandName = row.brand_id ? brands.get(row.brand_id) ?? null : null;
    const categoryName = row.category_id ? categories.get(row.category_id) ?? null : null;
    return {
      row,
      brandName,
      categoryName,
    };
  });

  const rankedRequests = requests.map(({ requestedName, requestedQuantity }) => {
    const terms = getProductSearchTerms(requestedName);
    const requestRows = new Set((candidatesBySearch.get(terms.join(" ")) ?? []).map((row) => row.id));
    return {
      requestedName,
      requestedQuantity,
      ranked: catalog
        .filter(({ row }) => requestRows.has(row.id))
        .map(({ row, brandName, categoryName }) => ({
          row,
          brandName,
          categoryName,
          confidence: scoreProductMatch({ ...row, brandName, categoryName }, requestedName),
        }))
        .filter((candidate) => candidate.confidence >= 0.28)
        .sort((a, b) => b.confidence - a.confidence)
        .slice(0, 4),
    };
  });
  const candidateIds = [...new Set(rankedRequests.flatMap(({ ranked }) => ranked.map(({ row }) => row.id)))];
  if (!candidateIds.length) return rankedRequests.map(({ requestedName, requestedQuantity }) => ({
    requestedName,
    requestedQuantity,
    status: "NOT_FOUND" as const,
    confidence: 0,
    product: null,
    alternatives: [],
  }));

  const [imagesResult, inventoryFirstPage] = await Promise.all([
    client.from("product_images").select("product_id,image_url").in("product_id", candidateIds).eq("is_primary", true).order("sort_order", { ascending: true }),
    client.from("inventory").select("id,product_id,quantity,reserved_quantity").in("product_id", candidateIds).order("id", { ascending: true }).range(0, 999),
  ]);
  if (imagesResult.error || inventoryFirstPage.error) {
    const failingQuery = imagesResult.error ?? inventoryFirstPage.error;
    console.error("Smart Match availability query failed:", failingQuery.message);
    throw new Error("Dantown catalogue availability is temporarily unavailable.");
  }

  const inventoryRows = [...(inventoryFirstPage.data ?? [])];
  while (inventoryRows.length > 0 && inventoryRows.length % 1000 === 0) {
    const lastInventoryId = inventoryRows[inventoryRows.length - 1].id;
    const { data: nextPage, error } = await client.from("inventory")
      .select("id,product_id,quantity,reserved_quantity")
      .in("product_id", candidateIds)
      .gt("id", lastInventoryId)
      .order("id", { ascending: true })
      .range(0, 999);
    if (error) {
      console.error("Smart Match inventory pagination failed:", error.message);
      throw new Error("Dantown catalogue availability is temporarily unavailable.");
    }
    inventoryRows.push(...(nextPage ?? []));
    if (!nextPage?.length || nextPage.length < 1000) break;
  }

  const images = new Map<string, string>();
  for (const image of imagesResult.data ?? []) {
    if (!images.has(image.product_id)) images.set(image.product_id, image.image_url);
  }
  const stock = new Map<string, number>();
  for (const row of inventoryRows) {
    stock.set(row.product_id, (stock.get(row.product_id) ?? 0) + Math.max(0, Number(row.quantity) - Number(row.reserved_quantity)));
  }
  const matchedProducts = new Map<string, SmartMatchProduct>();
  const candidateIdSet = new Set(candidateIds);
  for (const candidate of catalog) {
    if (!candidateIdSet.has(candidate.row.id)) continue;
    matchedProducts.set(candidate.row.id, {
      id: candidate.row.id,
      name: candidate.row.name,
      sku: candidate.row.sku,
      slug: candidate.row.slug,
      retailPrice: Number(candidate.row.retail_price),
      imageUrl: images.get(candidate.row.id) ?? null,
      brandName: candidate.brandName,
      categoryName: candidate.categoryName,
      availableQuantity: stock.get(candidate.row.id) ?? 0,
    });
  }

  return rankedRequests.map(({ requestedName, requestedQuantity, ranked }) => {
    const rankedWithProducts = ranked.flatMap((candidate) => {
      const product = matchedProducts.get(candidate.row.id);
      return product ? [{ product, confidence: candidate.confidence }] : [];
    });
    const best = rankedWithProducts[0];
    if (!best) return {
      requestedName,
      requestedQuantity,
      status: "NOT_FOUND" as const,
      confidence: 0,
      product: null,
      alternatives: [],
    };

    const isCloseMatch = best.confidence < 0.82;
    const status: SmartMatchStatus = isCloseMatch
      ? "ALTERNATIVE_AVAILABLE"
      : best.product.availableQuantity === 0
        ? "OUT_OF_STOCK"
        : best.product.availableQuantity < requestedQuantity
          ? "PARTIALLY_AVAILABLE"
          : "AVAILABLE";

    return {
      requestedName,
      requestedQuantity,
      status,
      confidence: best.confidence,
      product: best.product,
      alternatives: rankedWithProducts.slice(1, 4).map(({ product }) => product),
    };
  });
}

export async function matchCatalogProducts(client: SupabaseClient<Database>, query: string, requestedQuantity = 1) {
  return matchCatalogItems(client, [{ requestedName: query, requestedQuantity }]);
}
