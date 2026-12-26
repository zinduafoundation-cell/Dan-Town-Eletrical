import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createSupabaseServiceClient: vi.fn(),
  verifyOrderPaymentAccessToken: vi.fn(),
  getOrder: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: mocks.createSupabaseServiceClient,
}));

vi.mock("@/lib/payments/order-payment-access", () => ({
  verifyOrderPaymentAccessToken: mocks.verifyOrderPaymentAccessToken,
}));

import { POST } from "./route";

const orderId = "20000000-0000-4000-8000-000000000001";
const paymentToken = "a".repeat(48);

function makeRequest() {
  return new Request("https://shop.example/api/checkout/cash", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ orderId, paymentToken }),
  });
}

describe("cash checkout endpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createSupabaseServiceClient.mockReturnValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: mocks.getOrder,
          }),
        }),
      }),
      rpc: mocks.rpc,
    });
    mocks.getOrder.mockResolvedValue({
      data: {
        id: orderId,
        sales_channel: "ONLINE",
        payment_status: "PENDING",
        order_status: "PENDING",
        shipping_address: null,
        payment_access_token_hash: "stored-hash",
      },
      error: null,
    });
    mocks.verifyOrderPaymentAccessToken.mockReturnValue(true);
    mocks.rpc.mockResolvedValue({
      data: { method: "PAY_ON_PICKUP", status: "PENDING" },
      error: null,
    });
  });

  it("records cash at pickup as pending, without treating it as paid", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      orderId,
      paymentMethod: "PAY_ON_PICKUP",
      paymentStatus: "PENDING",
    });
    expect(mocks.rpc).toHaveBeenCalledWith("prepare_online_cash_payment", {
      target_order_id: orderId,
    });
  });

  it("rejects cash checkout for delivery orders", async () => {
    mocks.getOrder.mockResolvedValue({
      data: {
        id: orderId,
        sales_channel: "ONLINE",
        payment_status: "PENDING",
        order_status: "PENDING",
        shipping_address: { town: "Kitale" },
        payment_access_token_hash: "stored-hash",
      },
      error: null,
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(409);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("requires the order payment access token", async () => {
    mocks.verifyOrderPaymentAccessToken.mockReturnValue(false);

    const response = await POST(makeRequest());

    expect(response.status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
