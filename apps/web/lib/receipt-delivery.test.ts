import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createSupabaseServiceClient: vi.fn(),
  customerEmailDeliveryAllowed: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: mocks.createSupabaseServiceClient,
}));
vi.mock("@/lib/customer-notification-policy", () => ({
  customerEmailDeliveryAllowed: mocks.customerEmailDeliveryAllowed,
}));

import { sendVerifiedReceiptEmail } from "./receipt-delivery";

const orderId = "11111111-1111-4111-8111-111111111111";
const paymentId = "22222222-2222-4222-8222-222222222222";
const customerUserId = "33333333-3333-4333-8333-333333333333";

function makeQuery(
  result: { data: unknown; error: null },
  listResult = result,
) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    update: vi.fn(() => query),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    then: (resolve: (value: typeof listResult) => unknown, reject?: (error: unknown) => unknown) =>
      Promise.resolve(listResult).then(resolve, reject),
  };
  return query;
}

function setupReceiptDelivery(options: {
  paymentStatus?: string;
  userId?: string | null;
  transactionalEmail?: boolean;
  splitPayment?: boolean;
} = {}) {
  const responses: Record<string, { data: unknown; error: null }> = {
    orders: {
      data: {
        id: orderId,
        order_number: "DT-100",
        customer_id: "44444444-4444-4444-8444-444444444444",
        subtotal: 1000,
        discount: 0,
        vat: 160,
        delivery_fee: 0,
        total: 1160,
        balance_amount: 0,
      },
      error: null,
    },
    payments: {
      data: {
        id: paymentId,
        method: "MPESA",
        status: options.paymentStatus ?? "SUCCESS",
        amount: 1160,
        currency: "KES",
        created_at: "2026-12-25T12:00:00.000Z",
        provider: options.splitPayment ? "DANTOWN_POS_SPLIT" : "PAYSTACK",
      },
      error: null,
    },
    customers: {
      data: {
        name: "Customer",
        email: "customer@example.com",
        user_id: options.userId ?? null,
      },
      error: null,
    },
    order_items: {
      data: [{
        product_name_snapshot: "LED lamp",
        sku_snapshot: "LED-1",
        quantity: 2,
        line_total: 1000,
        vat: 160,
      }],
      error: null,
    },
    customer_notification_preferences: {
      data: {
        transactional_email: options.transactionalEmail ?? true,
        marketing_email: true,
        promotions_opt_in: true,
        products_opt_in: true,
      },
      error: null,
    },
    customer_notifications: { data: [], error: null },
    customer_notification_deliveries: { data: null, error: null },
  };
  let paymentQueryCount = 0;
  const paymentsList = options.splitPayment
    ? [
      { method: "CASH", amount: 400, provider: "DANTOWN_POS" },
      { method: "MPESA", amount: 760, provider: "DANTOWN_POS_SPLIT" },
    ]
    : [{ method: "MPESA", amount: 1160, provider: "PAYSTACK" }];
  const service = {
    from: vi.fn((table: string) => {
      if (table === "payments") {
        paymentQueryCount += 1;
        return makeQuery(
          responses.payments,
          paymentQueryCount === 1 ? responses.payments : { data: paymentsList, error: null },
        );
      }
      return makeQuery(responses[table] ?? { data: null, error: null });
    }),
    rpc: vi.fn().mockResolvedValue({ data: { document_number: "RCPT-100" }, error: null }),
    auth: { admin: { getUserById: vi.fn() } },
  };
  mocks.createSupabaseServiceClient.mockReturnValue(service);
  return service;
}

describe("sendVerifiedReceiptEmail", () => {
  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "test-resend-key");
    vi.stubEnv("CUSTOMER_EMAIL_FROM", "Dantown <sales@example.com>");
    mocks.customerEmailDeliveryAllowed.mockReturnValue(true);
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 })));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("sends an idempotent receipt only after a verified payment", async () => {
    setupReceiptDelivery();

    const result = await sendVerifiedReceiptEmail({
      orderId,
      paymentId,
      receiptNumber: "RCPT-100",
    });

    expect(result).toEqual({ status: "sent" });
    expect(fetch).toHaveBeenCalledWith("https://api.resend.com/emails", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({
        Authorization: "Bearer test-resend-key",
        "Idempotency-Key": `receipt-${paymentId}`,
      }),
    }));
    const requestBody = JSON.parse(vi.mocked(fetch).mock.calls[0][1]?.body as string);
    expect(requestBody.to).toEqual(["customer@example.com"]);
    expect(requestBody.subject).toContain("RCPT-100");
    expect(requestBody.html).toContain("LED lamp");
  });

  it("does not send for a payment that is not verified", async () => {
    setupReceiptDelivery({ paymentStatus: "PENDING" });

    await expect(sendVerifiedReceiptEmail({ orderId, paymentId }))
      .resolves.toEqual({ status: "skipped", reason: "payment_not_verified" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("includes all tenders in a split-sale receipt", async () => {
    setupReceiptDelivery({ splitPayment: true });

    const result = await sendVerifiedReceiptEmail({ orderId, paymentId });

    expect(result).toEqual({ status: "sent" });
    const requestBody = JSON.parse(vi.mocked(fetch).mock.calls[0][1]?.body as string);
    expect(requestBody.html).toContain("Split payment");
    expect(requestBody.html).toContain("KES 1,160.00");
  });

  it("respects the customer's transactional email preference", async () => {
    setupReceiptDelivery({ userId: customerUserId, transactionalEmail: false });
    const preferences = {
      transactional_email: false,
      marketing_email: true,
      promotions_opt_in: true,
      products_opt_in: true,
    };
    mocks.customerEmailDeliveryAllowed.mockReturnValue(false);

    await expect(sendVerifiedReceiptEmail({ orderId, paymentId }))
      .resolves.toEqual({ status: "skipped", reason: "transactional_email_disabled" });
    expect(mocks.customerEmailDeliveryAllowed).toHaveBeenCalledWith("payment", preferences);
    expect(fetch).not.toHaveBeenCalled();
  });
});
