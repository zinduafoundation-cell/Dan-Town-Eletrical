import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceClient: vi.fn(),
  createOrderPaymentAccessToken: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: mocks.createSupabaseServerClient,
  createSupabaseServiceClient: mocks.createSupabaseServiceClient,
}));

vi.mock("@/lib/payments/order-payment-access", () => ({
  createOrderPaymentAccessToken: mocks.createOrderPaymentAccessToken,
}));

import { POST } from "./route";

describe("online order creation endpoint", () => {
  it("rejects delivery orders without a shipping address before reserving stock", async () => {
    const response = await POST(new NextRequest("https://shop.example/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerName: "Test customer",
        phoneNumber: "0712345678",
        fulfillmentType: "delivery",
        shippingAddress: null,
        items: [{ productId: "20000000-0000-4000-8000-000000000001", quantity: 1 }],
        subtotal: 100,
        deliveryFee: 50,
        total: 150,
      }),
    }));

    expect(response.status).toBe(400);
    expect(mocks.createSupabaseServerClient).not.toHaveBeenCalled();
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });
});
