import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAuthorizationContext: vi.fn(),
  createSupabaseServiceClient: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({
  getAuthorizationContext: mocks.getAuthorizationContext,
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: mocks.createSupabaseServiceClient,
}));

import { PATCH } from "./route";

const params = { params: Promise.resolve({ quoteId: "af1e2b1d-7409-4ad7-b328-0c3400bb9d50" }) };

function request(body: unknown) {
  return new Request("https://shop.example/api/account/quotes/af1e2b1d-7409-4ad7-b328-0c3400bb9d50", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("customer quotation response API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAuthorizationContext.mockResolvedValue({ userId: "customer-user-1" });
    mocks.rpc.mockResolvedValue({ data: "ACCEPTED", error: null });
    mocks.createSupabaseServiceClient.mockReturnValue({ rpc: mocks.rpc });
  });

  it("requires authentication before accessing the database", async () => {
    mocks.getAuthorizationContext.mockResolvedValue(null);
    const response = await PATCH(request({ response: "ACCEPTED" }), params);

    expect(response.status).toBe(401);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("rejects malformed or unsupported responses", async () => {
    const response = await PATCH(request({ response: "CONVERTED" }), params);

    expect(response.status).toBe(400);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("records only the authenticated customer's explicit response", async () => {
    const response = await PATCH(request({ response: "ACCEPTED" }), params);

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("respond_to_customer_quotation", {
      target_quotation_id: "af1e2b1d-7409-4ad7-b328-0c3400bb9d50",
      actor_user_id: "customer-user-1",
      target_status: "ACCEPTED",
    });
    await expect(response.json()).resolves.toMatchObject({ response: "ACCEPTED" });
  });

  it("does not allow development authentication bypass to change a quotation", async () => {
    mocks.getAuthorizationContext.mockResolvedValue({ userId: "dev-bypass-user" });
    const response = await PATCH(request({ response: "REJECTED" }), params);

    expect(response.status).toBe(409);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("returns a conflict when the database reports an expired quotation", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "Quotation has expired" } });
    const response = await PATCH(request({ response: "REJECTED" }), params);

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: expect.stringContaining("expired") });
  });

  it("does not reveal quotations belonging to another customer", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "P0002", message: "Quotation not found or not accessible" } });
    const response = await PATCH(request({ response: "ACCEPTED" }), params);

    expect(response.status).toBe(404);
  });
});
