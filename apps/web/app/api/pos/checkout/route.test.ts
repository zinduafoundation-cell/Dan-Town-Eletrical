import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getPermissionGuard: vi.fn(),
  getStaffIdentity: vi.fn(),
  createSupabaseServiceClient: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({
  getPermissionGuard: mocks.getPermissionGuard,
  getStaffIdentity: mocks.getStaffIdentity,
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: mocks.createSupabaseServiceClient,
}));

import { POST } from "./route";

const customerId = "11111111-1111-4111-8111-111111111111";
const requestId = "22222222-2222-4222-8222-222222222222";
const productId = "33333333-3333-4333-8333-333333333333";
const orderId = "44444444-4444-4444-8444-444444444444";
const paymentId = "55555555-5555-4555-8555-555555555555";

function request(body: Record<string, unknown>) {
  return new Request("https://shop.example/api/pos/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function makeThenableQuery<T>(result: T) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    order: vi.fn(() => query),
    limit: vi.fn(() => query),
    update: vi.fn(() => query),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    then: (resolve: (value: T) => unknown, reject?: (error: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return query;
}

function setupCheckout(order: Record<string, unknown>) {
  const customers = makeThenableQuery({
    data: { id: customerId, name: "A Customer", phone: "0700000000" },
    error: null,
  });
  const items = makeThenableQuery({
    data: [{ product_name_snapshot: "LED lamp", sku_snapshot: "LED-1", quantity: 2, line_total: 100, vat: 0 }],
    error: null,
  });
  const payments = makeThenableQuery({ data: { id: paymentId }, error: null });
  const rpc = vi.fn(async (name: string) => {
    if (name === "complete_pos_sale_custom") return { data: order, error: null };
    if (name === "issue_verified_payment_receipt") {
      return { data: { document_number: "RCPT-1" }, error: null };
    }
    throw new Error(`Unexpected RPC: ${name}`);
  });
  const service = {
    from: vi.fn((table: string) => {
      if (table === "customers") return customers;
      if (table === "order_items") return items;
      if (table === "payments") return payments;
      throw new Error(`Unexpected table: ${table}`);
    }),
    rpc,
  };

  mocks.createSupabaseServiceClient.mockReturnValue(service);
  return { customers, items, payments, rpc, service };
}

const basePayload = {
  requestId,
  customerId,
  cashReceived: 0,
  subtotal: 100,
  vat: 0,
  total: 100,
  paymentMethod: "MPESA",
  paymentReference: "manual-confirmation",
  items: [{ productId, quantity: 2, unitPrice: 50, discount: 0 }],
};

describe("POS checkout API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getPermissionGuard.mockResolvedValue({ ok: true, status: 200, message: "Authorized", context: {} });
    mocks.getStaffIdentity.mockResolvedValue({ userId: "66666666-6666-4666-8666-666666666666", name: "Cashier", role: "CASHIER" });
  });

  it("records the deposit atomically through the sale RPC without follow-up updates", async () => {
    const order = {
      id: orderId,
      total: 100,
      subtotal: 100,
      discount: 0,
      vat: 0,
      delivery_fee: 0,
      balance_amount: 60,
      created_at: "2026-12-24T00:00:00Z",
    };
    const { items, payments, rpc } = setupCheckout(order);

    const response = await POST(request({
      ...basePayload,
      paymentMode: "DEPOSIT",
      depositAmount: 40,
    }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      change: 0,
      receipt: {
        orderId,
        total: 100,
        amountPaid: 40,
        balanceDue: 60,
        receiptNumber: "RCPT-1",
      },
    });
    expect(rpc).toHaveBeenCalledWith("complete_pos_sale_custom", expect.objectContaining({
      sale_mode: "DEPOSIT",
      sale_deposit_amount: 40,
    }));
    expect(items.update).not.toHaveBeenCalled();
    expect(payments.update).not.toHaveBeenCalled();
  });

  it("delegates credit exposure validation to the atomic sale RPC", async () => {
    const order = {
      id: orderId,
      total: 100,
      balance_amount: 100,
      due_date: "2026-12-31",
    };
    const { customers, rpc } = setupCheckout(order);

    const response = await POST(request({
      ...basePayload,
      paymentMode: "CREDIT",
      creditDueDate: "2026-12-31",
    }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      creditSale: true,
      balance: 100,
    });
    expect(customers.select).toHaveBeenCalledWith("id,name,phone");
    expect(rpc).toHaveBeenCalledWith("complete_pos_sale_custom", expect.objectContaining({
      sale_mode: "CREDIT",
      sale_due_date: "2026-12-31",
    }));
  });

  it("rejects a deposit without a saved customer", async () => {
    const { rpc } = setupCheckout({});

    const response = await POST(request({
      ...basePayload,
      customerId: null,
      paymentMode: "DEPOSIT",
      depositAmount: 40,
    }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "Deposit sales require a named customer.",
    });
    expect(rpc).not.toHaveBeenCalled();
  });
});
