import { NextResponse } from "next/server";
import { z } from "zod";
import { getPermissionGuard } from "@/lib/auth/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const searchSchema = z.string().trim().min(2).max(80);
const productSearchFields = ["name", "sku", "barcode", "manufacturer_part_number"] as const;

export async function GET(request: Request) {
  const guard = await getPermissionGuard("settings.manage");
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const parsed = searchSchema.safeParse(new URL(request.url).searchParams.get("q") ?? "");
  if (!parsed.success) return NextResponse.json({ error: "Enter at least two characters to search the catalogue." }, { status: 400 });
  const search = parsed.data.replace(/[%_]/g, "").trim();
  if (search.length < 2) return NextResponse.json({ error: "Enter at least two letters or numbers." }, { status: 400 });

  try {
    const client = createSupabaseServiceClient();
    const pattern = `%${search}%`;
    const [productSearchResults, { data: matchingBrands, error: brandError }] = await Promise.all([
      Promise.all(productSearchFields.map((field) => client.from("products")
        .select("id,name,sku,barcode,retail_price,brand_id")
        .eq("is_active", true)
        .eq("status", "ACTIVE")
        .ilike(field, pattern)
        .order("name")
        .limit(12))),
      client.from("brands").select("id,name").ilike("name", pattern).limit(12),
    ]);
    const productError = productSearchResults.find((result) => result.error)?.error;
    if (productError) throw productError;
    if (brandError) throw brandError;
    const directMatches = productSearchResults.flatMap((result) => result.data ?? []);

    const brandIds = (matchingBrands ?? []).map((brand) => brand.id);
    const { data: brandMatches, error: brandProductsError } = brandIds.length
      ? await client.from("products")
          .select("id,name,sku,barcode,retail_price,brand_id")
          .eq("is_active", true)
          .eq("status", "ACTIVE")
          .in("brand_id", brandIds)
          .order("name")
          .limit(12)
      : { data: [], error: null };
    if (brandProductsError) throw brandProductsError;

    const brandsById = new Map((matchingBrands ?? []).map((brand) => [brand.id, brand.name]));
    const uniqueProducts = new Map(
      [...directMatches, ...(brandMatches ?? [])].map((product) => [product.id, product]),
    );
    const matchedBrandIds = [...new Set(
      [...uniqueProducts.values()].flatMap((product) => product.brand_id ? [product.brand_id] : []),
    )];
    const { data: productBrands, error: productBrandsError } = matchedBrandIds.length
      ? await client.from("brands").select("id,name").in("id", matchedBrandIds)
      : { data: [], error: null };
    if (productBrandsError) throw productBrandsError;
    for (const brand of productBrands ?? []) brandsById.set(brand.id, brand.name);

    return NextResponse.json({
      data: [...uniqueProducts.values()].slice(0, 20).map((product) => ({
        id: product.id,
        name: product.name,
        sku: product.sku,
        barcode: product.barcode,
        brand: product.brand_id ? brandsById.get(product.brand_id) ?? null : null,
        retailPrice: Number(product.retail_price),
      })),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Unable to search catalogue for business documents:", error);
    return NextResponse.json({ error: "Catalogue products could not be searched." }, { status: 503 });
  }
}
