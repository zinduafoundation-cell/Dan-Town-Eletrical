import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getPermissionGuard: vi.fn(),
  createSupabaseServiceClient: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({
  getPermissionGuard: mocks.getPermissionGuard,
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: mocks.createSupabaseServiceClient,
}));

import { PATCH, POST } from "./route";

const requesterId = "66666666-6666-4666-8666-666666666666";
const managerId = "77777777-7777-4777-8777-777777777777";
const productId = "33333333-3333-4333-8333-333333333333";
const approvalId = "88888888-8888-4888-8888-888888888888";

function makeQuery(result: { data: unknown; error: unknown | null }) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    neq: vi.fn(() => query),
    in: vi.fn(() => query),
    order: vi.fn(() => query),
    limit: vi.fn(() => query),
    insert: vi.fn(() => query),
    update: vi.fn(() => query),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    then: (resolve: (value: typeof result) => unknown, reject?: (error: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return query;
}

function setupService(queries: Record<string, ReturnType<typeof makeQuery>[]>) {
  const service = {
    from: vi.fn((table: string) => {
      const next = queries[table]?.shift();
      if (!next) throw new Error(`Unexpected table query: ${table}`);
      return next;
    }),
  };
  mocks.createSupabaseServiceClient.mockReturnValue(service);
  return service;
}

function request(body: Record<string, unknown>) {
  return new Request("https://shop.example/api/pos/price-approvals", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POS price approval API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a pending request only for a price below the product minimum", async () => {
    mocks.getPermissionGuard.mockResolvedValue({
      ok: true,
      status: 200,
      message: "Authorized",
      context: { userId: requesterId },
    });
    const productQuery = makeQuery({
      data: { id: productId, is_active: true, status: "ACTIVE", minimum_selling_price: 40 },
      error: null,
    });
    const duplicateQuery = makeQuery({ data: null, error: null });
    const createQuery = makeQuery({ data: { id: approvalId }, error: null });
    const auditQuery = makeQuery({ data: null, error: null });
    const service = setupService({
      products: [productQuery],
      pos_price_change_approvals: [duplicateQuery, createQuery],
      audit_logs: [auditQuery],
    });

    const response = await POST(request({
      productId,
      requestedPrice: 35,
      reason: "Customer volume discount",
    }));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      approvalId,
      status: "PENDING",
    });
    expect(createQuery.insert).toHaveBeenCalledWith(expect.objectContaining({
      product_id: productId,
      requested_price: 35,
      requested_by: requesterId,
      status: "PENDING",
    }));
    expect(service.from).toHaveBeenCalledWith("audit_logs");
  });

  it("does not allow a manager to approve their own request", async () => {
    mocks.getPermissionGuard.mockResolvedValue({
      ok: true,
      status: 200,
      message: "Authorized",
      context: { userId: requesterId },
    });
    const pendingQuery = makeQuery({
      data: { id: approvalId, product_id: productId, requested_price: 35, requested_by: requesterId, status: "PENDING" },
      error: null,
    });
    const service = setupService({ pos_price_change_approvals: [pendingQuery] });
    const patchRequest = new Request("https://shop.example/api/pos/price-approvals", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approvalId, decision: "APPROVE" }),
    });

    const response = await PATCH(patchRequest);

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: "A different manager must review your own request.",
    });
    expect(service.from).toHaveBeenCalledTimes(1);
  });

  it("records an authorized manager decision and its audit event", async () => {
    mocks.getPermissionGuard.mockResolvedValue({
      ok: true,
      status: 200,
      message: "Authorized",
      context: { userId: managerId },
    });
    const pendingQuery = makeQuery({
      data: { id: approvalId, product_id: productId, requested_price: 35, requested_by: requesterId, status: "PENDING" },
      error: null,
    });
    const updateQuery = makeQuery({ data: { id: approvalId }, error: null });
    const auditQuery = makeQuery({ data: null, error: null });
    const service = setupService({
      pos_price_change_approvals: [pendingQuery, updateQuery],
      audit_logs: [auditQuery],
    });
    const patchRequest = new Request("https://shop.example/api/pos/price-approvals", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approvalId, decision: "APPROVE" }),
    });

    const response = await PATCH(patchRequest);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      approvalId,
      status: "APPROVED",
    });
    expect(updateQuery.update).toHaveBeenCalledWith(expect.objectContaining({
      status: "APPROVED",
      approved_by: managerId,
      reviewed_by: managerId,
    }));
    expect(updateQuery.eq).toHaveBeenCalledWith("status", "PENDING");
    expect(service.from).toHaveBeenCalledWith("audit_logs");
  });
});
