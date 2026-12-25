import "server-only";

import { customerEmailDeliveryAllowed } from "@/lib/customer-notification-policy";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { buildReceiptEmailHtml, type ReceiptEmailContent } from "@/lib/receipt-email-template";

export type ReceiptEmailDeliveryResult = {
  status: "sent" | "skipped" | "failed";
  reason?: string;
};

function formatPaymentMethod(method: string) {
  return method === "MPESA"
    ? "M-Pesa"
    : method.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (character) => character.toUpperCase());
}

async function markOrderNotificationsHandled(
  supabase: ReturnType<typeof createSupabaseServiceClient>,
  userId: string,
  orderId: string,
  paymentId: string,
) {
  const { data: notifications, error: notificationError } = await supabase
    .from("customer_notifications")
    .select("id")
    .eq("user_id", userId)
    .eq("related_type", "order")
    .eq("related_id", orderId)
    .in("type", ["order", "payment"]);
  if (notificationError) throw notificationError;
  const notificationIds = (notifications ?? []).map((notification) => notification.id);
  if (!notificationIds.length) return;

  const { error } = await supabase
    .from("customer_notification_deliveries")
    .update({
      status: "SKIPPED",
      claimed_by: null,
      claimed_at: null,
      last_error: `receipt_sent_directly:${paymentId}`,
      updated_at: new Date().toISOString(),
    })
    .in("notification_id", notificationIds)
    .eq("channel", "email")
    .in("status", ["PENDING", "RETRY"]);
  if (error) throw error;
}

export async function sendVerifiedReceiptEmail(input: {
  orderId: string;
  paymentId: string;
  actorUserId?: string | null;
  receiptNumber?: string;
}): Promise<ReceiptEmailDeliveryResult> {
  try {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.CUSTOMER_EMAIL_FROM;
    if (!apiKey || !from) {
      return { status: "skipped", reason: "email_provider_not_configured" };
    }

    const supabase = createSupabaseServiceClient();
    const [{ data: order, error: orderError }, { data: payment, error: paymentError }] = await Promise.all([
      supabase.from("orders")
        .select("id,order_number,customer_id,subtotal,discount,vat,delivery_fee,total,balance_amount")
        .eq("id", input.orderId)
        .maybeSingle(),
      supabase.from("payments")
        .select("id,method,status,amount,currency,created_at,provider")
        .eq("id", input.paymentId)
        .eq("order_id", input.orderId)
        .maybeSingle(),
    ]);
    if (orderError) throw orderError;
    if (paymentError) throw paymentError;
    if (!order || !payment || payment.status !== "SUCCESS") {
      return { status: "skipped", reason: "payment_not_verified" };
    }

    const [
      { data: customer, error: customerError },
      { data: items, error: itemsError },
      { data: orderPayments, error: orderPaymentsError },
    ] = await Promise.all([
      order.customer_id
        ? supabase.from("customers").select("name,email,user_id").eq("id", order.customer_id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      supabase.from("order_items")
        .select("product_name_snapshot,sku_snapshot,quantity,line_total,vat")
        .eq("order_id", order.id),
      supabase.from("payments")
        .select("method,amount,provider")
        .eq("order_id", order.id)
        .eq("status", "SUCCESS"),
    ]);
    if (customerError) throw customerError;
    if (itemsError) throw itemsError;
    if (orderPaymentsError) throw orderPaymentsError;
    if (!items?.length) throw new Error("The verified receipt has no recorded line items.");
    const isSplitSale = orderPayments?.some((orderPayment) => orderPayment.provider === "DANTOWN_POS_SPLIT") ?? false;

    let email = customer?.email?.trim() ?? "";
    if (!email && customer?.user_id) {
      const { data, error } = await supabase.auth.admin.getUserById(customer.user_id);
      if (error) throw new Error("Unable to resolve the receipt email address.");
      email = data.user?.email ?? "";
    }
    if (!email) return { status: "skipped", reason: "customer_email_unavailable" };

    if (customer?.user_id) {
      const { data: preferences, error } = await supabase
        .from("customer_notification_preferences")
        .select("transactional_email,marketing_email,promotions_opt_in,products_opt_in")
        .eq("user_id", customer.user_id)
        .maybeSingle();
      if (error) throw error;
      if (!customerEmailDeliveryAllowed("payment", preferences)) {
        return { status: "skipped", reason: "transactional_email_disabled" };
      }
    }

    let receiptNumber = input.receiptNumber;
    if (!receiptNumber) {
      const { data: existingReceipt, error: lookupError } = await supabase
        .from("business_documents")
        .select("document_number")
        .eq("document_type", "RECEIPT")
        .eq("related_reference", `PAYMENT:${payment.id}`)
        .maybeSingle();
      if (lookupError) throw lookupError;
      receiptNumber = existingReceipt?.document_number;
    }
    if (!receiptNumber) {
      const { data, error } = await supabase.rpc("issue_verified_payment_receipt", {
        target_payment_id: payment.id,
        actor_user_id: input.actorUserId ?? null,
      });
      if (error || !data) throw error ?? new Error("Verified receipt could not be issued.");
      receiptNumber = data.document_number;
    }

    const receipt: ReceiptEmailContent = {
      receiptNumber,
      orderNumber: order.order_number,
      date: payment.created_at,
      customerName: customer?.name ?? "Customer",
      currency: payment.currency,
      paymentMethod: isSplitSale ? "Split payment" : formatPaymentMethod(payment.method),
      items: items.map((item) => ({
        name: item.product_name_snapshot,
        sku: item.sku_snapshot,
        quantity: Number(item.quantity),
        total: Number(item.line_total) + Number(item.vat),
      })),
      subtotal: Number(order.subtotal),
      discount: Number(order.discount),
      tax: Number(order.vat),
      delivery: Number(order.delivery_fee),
      total: Number(order.total),
      amountPaid: isSplitSale
        ? (orderPayments ?? []).reduce((total, orderPayment) => total + Number(orderPayment.amount), 0)
        : Number(payment.amount),
      balanceDue: Number(order.balance_amount),
    };
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `receipt-${payment.id}`,
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: `Receipt ${receipt.receiptNumber} from Dantown Electrical`,
        html: buildReceiptEmailHtml(receipt),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error("Verified receipt email provider rejected delivery.", {
        orderId: order.id,
        status: response.status,
      });
      return { status: "failed", reason: `email_http_${response.status}` };
    }

    if (customer?.user_id) {
      try {
        await markOrderNotificationsHandled(supabase, customer.user_id, order.id, payment.id);
      } catch (error) {
        console.error("Receipt was emailed, but duplicate order email notifications could not be suppressed.", {
          orderId: order.id,
          message: error instanceof Error ? error.message : "unknown_error",
        });
      }
    }
    return { status: "sent" };
  } catch (error) {
    console.error("Verified receipt email delivery failed.", {
      orderId: input.orderId,
      paymentId: input.paymentId,
      message: error instanceof Error ? error.message : "unknown_error",
    });
    return { status: "failed", reason: "receipt_email_delivery_failed" };
  }
}
