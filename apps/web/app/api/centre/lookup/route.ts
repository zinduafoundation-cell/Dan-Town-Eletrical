import { NextResponse } from "next/server";
import { z } from "zod";
import type { Permission } from "@dantown/shared";
import { getPermissionGuard } from "@/lib/auth/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  kind: z.enum(["customer", "product", "supplier", "document"]),
  q: z.string().trim().min(2).max(80),
});

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const parsed = querySchema.safeParse({
    kind: params.get("kind") ?? "",
    q: params.get("q") ?? "",
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter at least two characters and choose a lookup type." }, { status: 400 });
  }

  const guardPermissions: Record<typeof parsed.data.kind, Permission> = {
    customer: "customers.read",
    product: "orders.read",
    supplier: "inventory.read",
    document: "settings.manage",
  };
  const guard = await getPermissionGuard(guardPermissions[parsed.data.kind]);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const supabase = createSupabaseServiceClient();
  const search = parsed.data.q.replace(/[%_,]/g, "").trim();
  const pattern = `%${search}%`;

  try {
    if (parsed.data.kind === "customer") {
      const { data, error } = await supabase.from("customers")
        .select("id,name,phone,email,tax_number")
        .eq("status", "ACTIVE")
        .or(`name.ilike.${pattern},phone.ilike.${pattern},email.ilike.${pattern}`)
        .order("name")
        .limit(10);
      if (error) throw error;
      return NextResponse.json({
        data: (data ?? []).map((item) => ({
          id: item.id,
          title: item.name,
          subtitle: item.phone || item.email || "Customer",
          detail: item.tax_number || null,
          phone: item.phone,
          email: item.email,
        })),
      });
    }

    if (parsed.data.kind === "supplier") {
      const { data, error } = await supabase.from("suppliers")
        .select("id,company_name,phone,email,tax_number")
        .eq("status", "ACTIVE")
        .or(`company_name.ilike.${pattern},phone.ilike.${pattern},email.ilike.${pattern}`)
        .order("company_name")
        .limit(10);
      if (error) throw error;
      return NextResponse.json({
        data: (data ?? []).map((item) => ({
          id: item.id,
          title: item.company_name,
          subtitle: item.phone || item.email || "Supplier",
          detail: item.tax_number || null,
        })),
      });
    }

    if (parsed.data.kind === "product") {
      const { data: products, error } = await supabase.from("products")
        .select("id,name,sku,barcode,retail_price")
        .eq("is_active", true)
        .eq("status", "ACTIVE")
        .or(`name.ilike.${pattern},sku.ilike.${pattern},barcode.ilike.${pattern}`)
        .order("name")
        .limit(12);
      if (error) throw error;
      const productIds = (products ?? []).map((item) => item.id);
      const [{ data: inventory }, { data: images }] = await Promise.all([
        productIds.length
          ? supabase.from("inventory").select("product_id,quantity,reserved_quantity").in("product_id", productIds)
          : Promise.resolve({ data: [] }),
        productIds.length
          ? supabase.from("product_images").select("product_id,image_url,is_primary").in("product_id", productIds).order("is_primary", { ascending: false })
          : Promise.resolve({ data: [] }),
      ]);
      const stockById = new Map<string, number>();
      for (const row of inventory ?? []) {
        stockById.set(row.product_id, (stockById.get(row.product_id) ?? 0) +
          Math.max(0, Number(row.quantity ?? 0) - Number(row.reserved_quantity ?? 0)));
      }
      const imageById = new Map((images ?? []).map((row) => [row.product_id, row.image_url]));
      return NextResponse.json({
        data: (products ?? []).map((item) => ({
          id: item.id,
          title: item.name,
          subtitle: item.sku ? `SKU ${item.sku}` : item.barcode ? `Barcode ${item.barcode}` : "Product",
          detail: `KSh ${Number(item.retail_price ?? 0).toLocaleString("en-KE")} · Stock ${stockById.get(item.id) ?? 0}`,
          price: Number(item.retail_price ?? 0),
          stock: stockById.get(item.id) ?? 0,
          sku: item.sku,
          barcode: item.barcode,
          imageUrl: imageById.get(item.id) ?? null,
        })),
      });
    }

    const { data: orders, error: orderError } = await supabase.from("orders")
      .select("id,order_number,total,created_at")
      .ilike("order_number", pattern)
      .order("created_at", { ascending: false })
      .limit(10);
    if (orderError) throw orderError;
    const [{ data: purchases, error: purchaseError }] = await Promise.all([
      supabase.from("purchase_orders")
        .select("id,order_number,total,created_at")
        .ilike("order_number", pattern)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);
    if (purchaseError) throw purchaseError;
    return NextResponse.json({
      data: [
        ...(orders ?? []).map((item) => ({
          id: item.id,
          title: item.order_number,
          subtitle: "Sales document",
          detail: `KSh ${Number(item.total).toLocaleString("en-KE")}`,
          reference: item.order_number,
          documentKind: "SALES",
        })),
        ...(purchases ?? []).map((item) => ({
          id: item.id,
          title: item.order_number,
          subtitle: "Purchase document",
          detail: `KSh ${Number(item.total).toLocaleString("en-KE")}`,
          reference: item.order_number,
          documentKind: "PURCHASE",
        })),
      ].sort((a, b) => b.title.localeCompare(a.title)).slice(0, 12),
    });
  } catch (error) {
    console.error("Shared lookup failed:", error);
    return NextResponse.json({ error: "Lookup failed. Try again." }, { status: 503 });
  }
}
