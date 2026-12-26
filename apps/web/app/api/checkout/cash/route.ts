import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyOrderPaymentAccessToken } from "@/lib/payments/order-payment-access";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

const requestSchema = z.object({
  orderId: z.string().uuid(),
  paymentToken: z.string().min(40).max(100),
});

export async function POST(request: Request) {
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid cash checkout request." }, { status: 400 });
  }

  try {
    const supabase = createSupabaseServiceClient();
    const { data: order, error: orderError } = await supabase
      .from("orders")
      .select("id,sales_channel,payment_status,order_status,shipping_address,payment_access_token_hash")
      .eq("id", parsed.data.orderId)
      .maybeSingle();
    if (orderError) throw orderError;
    if (!order || order.sales_channel !== "ONLINE") {
      return NextResponse.json({ error: "Online order not found." }, { status: 404 });
    }
    if (!verifyOrderPaymentAccessToken(parsed.data.paymentToken, order.payment_access_token_hash)) {
      return NextResponse.json({ error: "Payment access could not be verified for this order." }, { status: 403 });
    }
    if (order.shipping_address !== null) {
      return NextResponse.json({ error: "Cash payment is currently available for pickup orders only." }, { status: 409 });
    }
    if (order.payment_status !== "PENDING" || !["PENDING", "PAYMENT_PENDING"].includes(order.order_status)) {
      return NextResponse.json({ error: "This order is not awaiting payment." }, { status: 409 });
    }

    const { data: payment, error: paymentError } = await supabase.rpc(
      "prepare_online_cash_payment",
      { target_order_id: order.id },
    );
    if (paymentError || !payment) {
      console.error("Cash-at-pickup payment preparation failed:", paymentError);
      return NextResponse.json({ error: "Unable to prepare this order for cash at pickup." }, { status: 409 });
    }

    return NextResponse.json({
      orderId: order.id,
      paymentMethod: payment.method,
      paymentStatus: payment.status,
    });
  } catch (error) {
    console.error("Cash-at-pickup checkout failed:", error);
    return NextResponse.json({ error: "Unable to place this cash-at-pickup order." }, { status: 500 });
  }
}
