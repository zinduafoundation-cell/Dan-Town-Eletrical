import { NextResponse } from "next/server";
import { getPermissionGuard } from "@/lib/auth/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const pageSize = 24;

export async function GET(request: Request) {
  const guard = await getPermissionGuard("settings.manage");
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const params = new URL(request.url).searchParams;
  const requestedPage = Number.parseInt(params.get("page") ?? "1", 10);
  const page = Number.isSafeInteger(requestedPage) ? Math.max(1, requestedPage) : 1;
  const queryText = (params.get("q") ?? "").replace(/[%_]/g, "").trim().slice(0, 80);
  const client = createSupabaseServiceClient();
  let query = client.from("products").select("id,name,retail_price", { count: "exact" })
    .eq("is_active", true).eq("status", "ACTIVE").order("name")
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (queryText) query = query.ilike("name", `%${queryText}%`);

  const { data, count, error } = await query;
  if (error) return NextResponse.json({ error: "The catalogue could not be loaded." }, { status: 503 });

  const productIds = (data ?? []).map((product) => product.id);
  const { data: images, error: imageError } = productIds.length
    ? await client.from("product_images").select("product_id,image_url,is_primary")
        .in("product_id", productIds).order("is_primary", { ascending: false })
    : { data: [], error: null };
  if (imageError) return NextResponse.json({ error: "Product images could not be loaded." }, { status: 503 });

  return NextResponse.json({
    pages: Math.max(1, Math.ceil((count ?? 0) / pageSize)),
    data: (data ?? []).map((product) => ({
      id: product.id,
      name: product.name,
      price: Number(product.retail_price),
      image: images.find((image) => image.product_id === product.id)?.image_url ?? null,
    })),
  });
}
