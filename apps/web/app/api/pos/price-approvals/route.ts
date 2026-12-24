import { NextResponse } from "next/server";
import { z } from "zod";
import type { Database, PosPriceChangeApproval } from "@dantown/database";
import { getPermissionGuard } from "@/lib/auth/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

const requestSchema = z.object({
  productId: z.string().uuid(),
  requestedPrice: z.number().finite().nonnegative().max(1_000_000_000)
    .refine((price) => Math.abs(price - Number(price.toFixed(2))) < 0.00000001, "Use no more than two decimal places."),
  reason: z.string().trim().min(3).max(500),
});
const decisionSchema = z.object({
  approvalId: z.string().uuid(),
  decision: z.enum(["APPROVE", "REJECT"]),
});
const staffUserIdSchema = z.string().uuid();

function auditWarning(error: unknown, action: string) {
  console.error(`POS price approval ${action} audit logging failed:`, error);
  return "The approval was saved, but its audit record could not be written. Contact an administrator.";
}

async function readJson(request: Request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export async function GET() {
  try {
    const approvalGuard = await getPermissionGuard("pricing.approve");
    const canApprove = approvalGuard.ok;
    const guard = canApprove ? approvalGuard : await getPermissionGuard("orders.create");
    if (!guard.ok || !guard.context) {
      return NextResponse.json({ error: guard.message }, { status: guard.status });
    }
    const actorId = staffUserIdSchema.safeParse(guard.context.userId);
    if (!actorId.success) {
      return NextResponse.json({ error: "Price approvals require a signed-in staff account." }, { status: 403 });
    }

    const supabase = createSupabaseServiceClient();
    let query = supabase
      .from("pos_price_change_approvals")
      .select("id,product_id,requested_price,reason,status,requested_by,approved_by,reviewed_by,created_at,approved_at,reviewed_at")
      .order("created_at", { ascending: false })
      .limit(50);
    if (canApprove) query = query.eq("status", "PENDING");
    else query = query.eq("requested_by", actorId.data);

    const { data, error } = await query;
    if (error) throw error;
    const approvals = (data ?? []) as PosPriceChangeApproval[];
    const productIds = [...new Set(approvals.map((approval) => approval.product_id))];
    const staffIds = [...new Set(approvals.flatMap((approval) => [
      approval.requested_by,
      approval.reviewed_by,
    ]).filter((id): id is string => Boolean(id)))];
    const [productsResult, staffResult] = await Promise.all([
      productIds.length
        ? supabase.from("products").select("id,name,sku,minimum_selling_price").in("id", productIds)
        : Promise.resolve({ data: [], error: null }),
      staffIds.length
        ? supabase.from("profiles").select("id,full_name").in("id", staffIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (productsResult.error) throw productsResult.error;
    if (staffResult.error) throw staffResult.error;

    const products = new Map((productsResult.data ?? []).map((product) => [product.id, product]));
    const staff = new Map((staffResult.data ?? []).map((profile) => [profile.id, profile.full_name]));
    return NextResponse.json({
      success: true,
      canApprove,
      approvals: approvals.map((approval) => {
        const product = products.get(approval.product_id);
        return {
          id: approval.id,
          productId: approval.product_id,
          productName: product?.name ?? "Unavailable product",
          sku: product?.sku ?? "",
          minimumPrice: Number(product?.minimum_selling_price ?? 0),
          requestedPrice: Number(approval.requested_price),
          reason: approval.reason,
          status: approval.status,
          requestedByName: staff.get(approval.requested_by) ?? "Staff member",
          requestedByCurrentUser: approval.requested_by === actorId.data,
          reviewedByName: approval.reviewed_by ? staff.get(approval.reviewed_by) ?? "Manager" : null,
          createdAt: approval.created_at,
          approvedAt: approval.approved_at,
          reviewedAt: approval.reviewed_at,
        };
      }),
    });
  } catch (error) {
    console.error("Unable to load POS price approvals:", error);
    return NextResponse.json({ error: "Price approvals are unavailable. Try again shortly." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const guard = await getPermissionGuard("orders.create");
    if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
    if (!guard.context) return NextResponse.json({ error: "Authentication is required." }, { status: 401 });
    const actorId = staffUserIdSchema.safeParse(guard.context.userId);
    if (!actorId.success) {
      return NextResponse.json({ error: "Price approvals require a signed-in staff account." }, { status: 403 });
    }

    const parsed = requestSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the price and reason." }, { status: 400 });
    }

    const supabase = createSupabaseServiceClient();
    const { data: product, error: productError } = await supabase
      .from("products")
      .select("id,is_active,status,minimum_selling_price")
      .eq("id", parsed.data.productId)
      .maybeSingle();
    if (productError) throw productError;
    if (!product || !product.is_active || product.status !== "ACTIVE") {
      return NextResponse.json({ error: "This product is not available for sale." }, { status: 404 });
    }
    if (parsed.data.requestedPrice >= Number(product.minimum_selling_price ?? 0)) {
      return NextResponse.json({ error: "Manager approval is only required below the product minimum price." }, { status: 400 });
    }

    const { data: existing, error: existingError } = await supabase
      .from("pos_price_change_approvals")
      .select("id")
      .eq("product_id", parsed.data.productId)
      .eq("requested_price", parsed.data.requestedPrice)
      .eq("requested_by", actorId.data)
      .eq("status", "PENDING")
      .maybeSingle();
    if (existingError) throw existingError;
    if (existing) return NextResponse.json({ success: true, approvalId: existing.id, status: "PENDING" });

    const approval: Database["public"]["Tables"]["pos_price_change_approvals"]["Insert"] = {
      product_id: parsed.data.productId,
      requested_price: parsed.data.requestedPrice,
      reason: parsed.data.reason,
      requested_by: actorId.data,
      status: "PENDING",
      approved_by: null,
      reviewed_by: null,
    };
    const { data: created, error: createError } = await supabase
      .from("pos_price_change_approvals")
      .insert(approval)
      .select("id")
      .single();
    if (createError) throw createError;

    const { error: auditError } = await supabase.from("audit_logs").insert({
      user_id: actorId.data,
      action: "POS_PRICE_APPROVAL_REQUESTED",
      resource_type: "pos_price_change_approval",
      resource_id: created.id,
      new_data: {
        product_id: parsed.data.productId,
        requested_price: parsed.data.requestedPrice,
        reason: parsed.data.reason,
      },
    });
    const warning = auditError ? auditWarning(auditError, "request") : null;
    return NextResponse.json({
      success: true,
      approvalId: created.id,
      status: "PENDING",
      ...(warning ? { warning } : {}),
    }, { status: 201 });
  } catch (error) {
    console.error("Unable to request POS price approval:", error);
    return NextResponse.json({ error: "Unable to request manager price approval." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const guard = await getPermissionGuard("pricing.approve");
    if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
    if (!guard.context) return NextResponse.json({ error: "Authentication is required." }, { status: 401 });
    const actorId = staffUserIdSchema.safeParse(guard.context.userId);
    if (!actorId.success) {
      return NextResponse.json({ error: "Price approvals require a signed-in staff account." }, { status: 403 });
    }

    const parsed = decisionSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      return NextResponse.json({ error: "Choose a pending approval and a valid decision." }, { status: 400 });
    }

    const supabase = createSupabaseServiceClient();
    const { data: pending, error: pendingError } = await supabase
      .from("pos_price_change_approvals")
      .select("id,product_id,requested_price,requested_by,status")
      .eq("id", parsed.data.approvalId)
      .maybeSingle();
    if (pendingError) throw pendingError;
    if (!pending) return NextResponse.json({ error: "Price approval request not found." }, { status: 404 });
    if (pending.requested_by === actorId.data) {
      return NextResponse.json({ error: "A different manager must review your own request." }, { status: 403 });
    }
    if (pending.status !== "PENDING") {
      return NextResponse.json({ error: "This price approval has already been reviewed." }, { status: 409 });
    }

    const reviewedAt = new Date().toISOString();
    const approved = parsed.data.decision === "APPROVE";
    const { data: updated, error: updateError } = await supabase
      .from("pos_price_change_approvals")
      .update({
        status: approved ? "APPROVED" : "REJECTED",
        approved_by: approved ? actorId.data : null,
        approved_at: approved ? reviewedAt : null,
        reviewed_by: actorId.data,
        reviewed_at: reviewedAt,
      })
      .eq("id", parsed.data.approvalId)
      .eq("status", "PENDING")
      .neq("requested_by", actorId.data)
      .select("id")
      .maybeSingle();
    if (updateError) throw updateError;
    if (!updated) {
      return NextResponse.json({ error: "This price approval was reviewed by someone else. Refresh the queue." }, { status: 409 });
    }

    const { error: auditError } = await supabase.from("audit_logs").insert({
      user_id: actorId.data,
      action: approved ? "POS_PRICE_APPROVAL_APPROVED" : "POS_PRICE_APPROVAL_REJECTED",
      resource_type: "pos_price_change_approval",
      resource_id: updated.id,
      new_data: {
        product_id: pending.product_id,
        requested_price: Number(pending.requested_price),
        requested_by: pending.requested_by,
      },
    });
    const warning = auditError ? auditWarning(auditError, "decision") : null;
    return NextResponse.json({
      success: true,
      approvalId: updated.id,
      status: approved ? "APPROVED" : "REJECTED",
      ...(warning ? { warning } : {}),
    });
  } catch (error) {
    console.error("Unable to review POS price approval:", error);
    return NextResponse.json({ error: "Unable to save the price approval decision." }, { status: 500 });
  }
}
