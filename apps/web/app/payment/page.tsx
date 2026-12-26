import type { Metadata } from "next";
import { StorefrontShell } from "@/components/storefront";
import { PaymentPageClient } from "@/components/payment/payment-page-client";
import { loadPaymentProviderReadiness, loadPaymentProviderSettings } from "@/lib/payments/payment-provider-settings";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Payment",
  description: "Choose how you would like to complete your Dantown Electrical order."
};

export default async function PaymentPage({
  searchParams
}: {
  searchParams: Promise<{ orderId?: string; orderNumber?: string; total?: string }>;
}) {
  const params = await searchParams;
  const { settings } = await loadPaymentProviderSettings();
  const readiness = await loadPaymentProviderReadiness(settings);
  let cashAtPickupAvailable = false;
  let cashUnavailableForDelivery = false;
  if (params.orderId) {
    const supabase = createSupabaseServiceClient();
    const { data: order, error } = await supabase
      .from("orders")
      .select("sales_channel,shipping_address,payment_status,order_status")
      .eq("id", params.orderId)
      .maybeSingle();
    if (error) throw new Error(`Unable to verify cash checkout eligibility: ${error.message}`);
    cashAtPickupAvailable = order?.sales_channel === "ONLINE"
      && order.shipping_address === null
      && order.payment_status === "PENDING"
      && ["PENDING", "PAYMENT_PENDING"].includes(order.order_status);
    cashUnavailableForDelivery = order?.sales_channel === "ONLINE"
      && order.shipping_address !== null
      && order.payment_status === "PENDING"
      && ["PENDING", "PAYMENT_PENDING"].includes(order.order_status);
  }
  const enabledProviders = [
    ...(readiness.pesapal.online ? ["PESAPAL" as const] : []),
    ...(readiness.paystack.online ? ["PAYSTACK" as const] : []),
  ];

  return (
    <StorefrontShell>
      <PaymentPageClient
        orderId={params.orderId ?? ""}
        orderNumber={params.orderNumber ?? ""}
        total={Number(params.total ?? 0)}
        enabledProviders={enabledProviders}
        cashAtPickupAvailable={cashAtPickupAvailable}
        cashUnavailableForDelivery={cashUnavailableForDelivery}
      />
    </StorefrontShell>
  );
}
