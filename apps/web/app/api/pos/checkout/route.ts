import { NextResponse } from "next/server";
import { z } from "zod";
import { getPermissionGuard, getStaffIdentity } from "@/lib/auth/server";
import { sendVerifiedReceiptEmail } from "@/lib/receipt-delivery";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

const checkoutSchema = z.object({
  requestId: z.string().uuid(),
  customerId: z.string().uuid().nullable(),
  cashReceived: z.number().finite().nonnegative().max(1_000_000_000),
  subtotal: z.number().finite().nonnegative(),
  vat: z.number().finite().nonnegative(),
  total: z.number().finite().positive(),
  paymentMode: z.enum(["CASH","MANUAL","SPLIT","DEPOSIT","CREDIT"]).default("CASH"),
  paymentMethod: z.enum(["CASH","MPESA","CARD","BANK_TRANSFER","COD","PAY_ON_PICKUP"]).default("CASH"),
  paymentReference: z.string().trim().max(160).optional(),
  depositAmount: z.number().finite().nonnegative().optional(),
  creditDueDate: z.string().date().optional(),
  splitPayments: z.array(z.object({
    method: z.enum(["CASH","MPESA","CARD","BANK_TRANSFER"]),
    amount: z.number().finite().positive(),
  })).length(2).optional(),
  items: z.array(z.object({
    productId: z.string().uuid(),
    quantity: z.number().int().positive().max(100_000),
    unitPrice: z.number().finite().nonnegative().max(1_000_000_000).optional(),
    discount: z.number().finite().nonnegative().max(1_000_000_000).optional(),
    approvalId: z.string().uuid().nullable().optional(),
  })).min(1).max(500),
});
const offlineHeadersSchema = z.object({
  transactionId: z.string().uuid(),
  deviceId: z.string().trim().min(1).max(120),
  staffId: z.string().uuid(),
});

export async function POST(request: Request) {
  try {
    const guard = await getPermissionGuard("orders.create");
    if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
    const rawOfflineHeaders = {
      transactionId: request.headers.get("X-Offline-Transaction-Id"),
      deviceId: request.headers.get("X-Offline-Device-Id"),
      staffId: request.headers.get("X-Offline-Staff-Id"),
    };
    const hasOfflineHeader = Object.values(rawOfflineHeaders).some(Boolean);
    const offlineHeaders = hasOfflineHeader
      ? offlineHeadersSchema.safeParse(rawOfflineHeaders)
      : null;
    if (offlineHeaders && !offlineHeaders.success) {
      return NextResponse.json({ error: "Offline sale identity is incomplete or invalid." }, { status: 400 });
    }
    const parsed = checkoutSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Review the cash amount and sale items." }, { status: 400 });
    }
    const staff = await getStaffIdentity(guard.context);
    if (offlineHeaders?.success && (
      offlineHeaders.data.staffId !== staff.userId
      || offlineHeaders.data.transactionId !== parsed.data.requestId
    )) {
      return NextResponse.json({ error: "Offline sale owner or transaction identity does not match this request." }, { status: 403 });
    }
    const supabase = createSupabaseServiceClient();
    if (offlineHeaders?.success && (
      parsed.data.paymentMode !== "CASH"
      || parsed.data.paymentMethod !== "CASH"
      || parsed.data.items.some((item) => (item.discount ?? 0) > 0)
    )) {
      return NextResponse.json({ error: "Offline sync only accepts unmodified cash sales." }, { status: 400 });
    }
    const productIds = [...new Set(parsed.data.items.map((item) => item.productId))];
    const { data: pricedProducts, error: productError } = await supabase
      .from("products")
      .select("id,retail_price,minimum_selling_price")
      .in("id", productIds);
    if (productError) throw productError;
    const productPrices = new Map((pricedProducts ?? []).map((product) => [product.id, {
      retail: Number(product.retail_price ?? 0),
      minimum: Number(product.minimum_selling_price ?? 0),
    }]));
    const groupedLines = new Map<string, { quantity: number; unitPrice: number; discount: number }>();
    for (const item of parsed.data.items) {
      const line = groupedLines.get(item.productId) ?? { quantity: 0, unitPrice: -1, discount: 0 };
      line.quantity += item.quantity;
      line.unitPrice = Math.max(line.unitPrice, item.unitPrice ?? -1);
      line.discount += item.discount ?? 0;
      groupedLines.set(item.productId, line);
      const productPrice = productPrices.get(item.productId);
      if (offlineHeaders?.success && item.unitPrice !== undefined
        && productPrice && Math.round(item.unitPrice * 100) !== Math.round(productPrice.retail * 100)) {
        return NextResponse.json({ error: "An offline sale price changed. Review the sale before syncing it." }, { status: 409 });
      }
    }
    if (!offlineHeaders?.success) {
      for (const [productId, line] of groupedLines) {
        const minimumPrice = productPrices.get(productId)?.minimum ?? 0;
        const discountedUnitPrice = line.unitPrice - line.discount / line.quantity;
        if (
          line.discount > 0
          && (line.unitPrice < minimumPrice || discountedUnitPrice < minimumPrice)
        ) {
          return NextResponse.json({
            error: "Discounts cannot reduce the price below the product minimum. Set a lower unit price and request manager approval.",
          }, { status: 400 });
        }
      }
    }
    if (parsed.data.paymentMode === "CASH" && !offlineHeaders?.success) {
      const { data: activeSessions, error: sessionError } = await supabase
        .from("pos_sessions")
        .select("id")
        .eq("employee_id", staff.userId)
        .eq("status", "OPEN")
        .limit(2);
      if (sessionError) throw sessionError;
      if (activeSessions?.length !== 1) {
        const retryableOfflineError = offlineHeaders?.success && activeSessions?.length === 0;
        return NextResponse.json({
          error: activeSessions?.length
            ? "More than one open cash session exists. Reconcile them before accepting cash."
            : "Open a cash session before accepting cash."
        }, { status: retryableOfflineError ? 503 : 409 });
      }
    }
    const saleItems = parsed.data.items.map((item) => ({
      product_id: item.productId,
      quantity: item.quantity,
      unit_price: item.unitPrice,
      discount: item.discount ?? 0,
      approval_id: item.approvalId ?? null,
    }));
    let orderResult;
    if (offlineHeaders?.success) {
      orderResult = await supabase.rpc("complete_pos_offline_cash_sale", {
        sale_offline_transaction_id: offlineHeaders.data.transactionId,
        sale_offline_device_id: offlineHeaders.data.deviceId,
        sale_staff_user_id: staff.userId,
        sale_order_number: `DT-OF-${offlineHeaders.data.transactionId.replaceAll("-", "").slice(0, 16).toUpperCase()}`,
        sale_customer_id: parsed.data.customerId,
        sale_subtotal: parsed.data.subtotal,
        sale_vat: parsed.data.vat,
        sale_total: parsed.data.total,
        sale_staff_name: staff.name,
        sale_staff_role: staff.role,
        sale_items: saleItems,
        sale_cash_received: parsed.data.cashReceived,
        sale_payload: parsed.data,
      });
    } else if (parsed.data.paymentMode === "CASH") {
      orderResult = await supabase.rpc("complete_pos_cash_sale_custom", {
        sale_order_number: `DT-CS-${parsed.data.requestId.replaceAll("-", "").slice(0, 16).toUpperCase()}`,
        sale_customer_id: parsed.data.customerId,
        sale_staff_user_id: staff.userId,
        sale_staff_name: staff.name,
        sale_staff_role: staff.role,
        sale_items: saleItems,
        sale_cash_received: parsed.data.cashReceived,
      });
    } else if (parsed.data.paymentMode === "SPLIT") {
      const splitPayments = (parsed.data as typeof parsed.data & { splitPayments?: Array<{ method: "MPESA" | "CARD" | "BANK_TRANSFER" | "CASH"; amount: number }> }).splitPayments;
      if (!splitPayments || splitPayments.length !== 2 || splitPayments.some((payment) => payment.amount <= 0)) {
        return NextResponse.json({ error: "Enter exactly two positive split payment amounts." }, { status: 400 });
      }
      orderResult = await supabase.rpc("complete_pos_sale_custom_split", {
        sale_order_number: `DT-SP-${parsed.data.requestId.replaceAll("-", "").slice(0, 16).toUpperCase()}`,
        sale_customer_id: parsed.data.customerId,
        sale_staff_user_id: staff.userId,
        sale_staff_name: staff.name,
        sale_staff_role: staff.role,
        sale_items: saleItems,
        sale_split_payments: splitPayments,
      });
    } else {
      if (parsed.data.paymentMode === "CREDIT") {
        if (!parsed.data.customerId || !parsed.data.creditDueDate) {
          return NextResponse.json({ error: "Credit sales require a named customer and due date." }, { status: 400 });
        }
        const { data: customer, error: customerError } = await supabase
          .from("customers")
          .select("id,name,phone")
          .eq("id", parsed.data.customerId)
          .maybeSingle();
        if (customerError) throw customerError;
        if (!customer?.phone) return NextResponse.json({ error: "Credit sales require a customer phone number." }, { status: 400 });
      }
      const mode = parsed.data.paymentMode === "CREDIT" ? "CREDIT" : parsed.data.paymentMode === "DEPOSIT" ? "DEPOSIT" : "PAID";
      const depositAmount = parsed.data.paymentMode === "DEPOSIT" ? Number(parsed.data.depositAmount ?? 0) : 0;
      if (mode === "DEPOSIT" && !parsed.data.customerId) {
        return NextResponse.json({ error: "Deposit sales require a named customer." }, { status: 400 });
      }
      if (mode === "DEPOSIT" && (depositAmount <= 0 || depositAmount >= parsed.data.total)) {
        return NextResponse.json({ error: "Enter a deposit greater than zero and below the sale total." }, { status: 400 });
      }
      orderResult = await supabase.rpc("complete_pos_sale_custom", {
        sale_order_number: `DT-${mode}-${parsed.data.requestId.replaceAll("-", "").slice(0, 16).toUpperCase()}`,
        sale_customer_id: parsed.data.customerId,
        sale_staff_user_id: staff.userId,
        sale_staff_name: staff.name,
        sale_staff_role: staff.role,
        sale_items: saleItems,
        sale_payment_method: parsed.data.paymentMethod as "MPESA" | "CASH" | "CARD" | "BANK_TRANSFER" | "PAY_ON_PICKUP" | "COD",
        sale_payment_reference: parsed.data.paymentReference ?? null,
        sale_payment_manually_confirmed: true,
        sale_mode: mode,
        sale_due_date: parsed.data.creditDueDate ?? null,
        sale_deposit_amount: mode === "DEPOSIT" ? depositAmount : 0,
      });
    }
    const { data: order, error: orderError } = orderResult;
    if (orderError || !order) {
      console.error("POS cash checkout failed:", orderError);
      if (
        offlineHeaders?.success
        && orderError?.message.includes("Exactly one open cash session is required")
      ) {
        const { data: activeSessions, error: sessionError } = await supabase
          .from("pos_sessions")
          .select("id")
          .eq("employee_id", staff.userId)
          .eq("status", "OPEN")
          .limit(2);
        if (sessionError) throw sessionError;
        const hasNoOpenSession = activeSessions?.length === 0;
        return NextResponse.json({
          error: hasNoOpenSession
            ? "Open a cash session to sync this offline sale."
            : "More than one open cash session exists. Reconcile them before syncing offline sales.",
        }, { status: hasNoOpenSession ? 503 : 409 });
      }
      return NextResponse.json({
        error: orderError?.code === "23505"
          ? "This cash sale has already been submitted. Check the order register before accepting payment again."
          : orderError?.message ?? "Unable to record this cash sale.",
      }, { status: orderError?.code === "23505" ? 409 : 400 });
    }

    if (parsed.data.paymentMode === "CREDIT") {
      return NextResponse.json({
        success: true,
        change: 0,
        creditSale: true,
        orderId: order.id,
        total: Number(order.total),
        balance: Number(order.balance_amount),
        dueDate: order.due_date,
      });
    }
    const { data: items, error: itemsError } = await supabase
      .from("order_items")
      .select("product_name_snapshot,sku_snapshot,quantity,line_total,vat")
      .eq("order_id", order.id);
    if (itemsError) throw itemsError;
    if (!items?.length) throw new Error("The confirmed cash sale has no recorded items.");
    const { data: payment, error: paymentError } = await supabase
      .from("payments")
      .select("id")
      .eq("order_id", order.id)
      .eq("status", "SUCCESS")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (paymentError) throw paymentError;
    if (!payment) throw new Error("The confirmed cash sale has no verified payment record.");
    const { data: receiptDocument, error: receiptError } = await supabase.rpc("issue_verified_payment_receipt", {
      target_payment_id: payment.id,
      actor_user_id: staff.userId,
    });
    if (receiptError || !receiptDocument) throw receiptError ?? new Error("Verified payment receipt could not be issued.");
    const receiptEmail = await sendVerifiedReceiptEmail({
      orderId: order.id,
      paymentId: payment.id,
      actorUserId: staff.userId,
      receiptNumber: receiptDocument.document_number,
    });

    return NextResponse.json({
      success: true,
      receiptEmail,
      change: parsed.data.paymentMode === "CASH"
        ? Number((parsed.data.cashReceived - Number(order.total)).toFixed(2))
        : 0,
      receipt: {
        orderId: order.id,
        receiptNumber: receiptDocument.document_number,
        subtotal: Number(order.subtotal),
        discount: Number(order.discount),
        tax: Number(order.vat),
        delivery: Number(order.delivery_fee),
        total: Number(order.total),
        amountPaid: parsed.data.paymentMode === "DEPOSIT"
          ? Number(order.total) - Number(order.balance_amount)
          : Number(order.total),
        balanceDue: Number(order.balance_amount),
        paymentMethod: parsed.data.paymentMode === "CASH"
          ? "Cash"
          : parsed.data.paymentMode === "SPLIT"
            ? "Split payment"
            : parsed.data.paymentMethod === "MPESA"
              ? "M-Pesa · manually confirmed"
              : parsed.data.paymentMethod === "CARD"
                ? "Card · manually confirmed"
                : parsed.data.paymentMethod === "BANK_TRANSFER"
                  ? "Bank · manually confirmed"
                  : "Manual payment",
        date: order.created_at,
        items: items.map((item) => ({
          name: item.product_name_snapshot,
          sku: item.sku_snapshot,
          qty: item.quantity,
          total: Number(item.line_total) + Number(item.vat),
        })),
      },
    });
  } catch (error) {
    console.error("POS cash checkout request failed:", error);
    return NextResponse.json({ error: "Unable to record this POS cash sale." }, { status: 500 });
  }
}
