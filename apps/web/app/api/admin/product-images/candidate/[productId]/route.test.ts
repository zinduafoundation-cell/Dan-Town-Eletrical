import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getPermissionGuard: vi.fn(),
  createSupabaseServiceClient: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({ getPermissionGuard: mocks.getPermissionGuard }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: mocks.createSupabaseServiceClient }));

import { POST } from "./route";

function queryMock(result: { data?: unknown; error?: unknown } = {}) {
  const resolved = { data: result.data ?? null, error: result.error ?? null };
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    lt: vi.fn(() => query),
    order: vi.fn(() => query),
    limit: vi.fn(() => query),
    update: vi.fn(() => query),
    insert: vi.fn(() => query),
    maybeSingle: vi.fn().mockResolvedValue(resolved),
    single: vi.fn().mockResolvedValue(resolved),
    then: (resolve: (value: typeof resolved) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(resolved).then(resolve, reject),
  };
  return query;
}

function uploadRequest() {
  const form = new FormData();
  form.set("file", new File([Uint8Array.from([0xff, 0xd8, 0xff, 0x00])], "candidate.jpg", { type: "image/jpeg" }));
  return new Request("https://shop.example/api/admin/product-images/candidate/00000000-0000-4000-8000-000000000001", {
    method: "POST",
    body: form,
  });
}

describe("product image candidate upload recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getPermissionGuard.mockResolvedValue({
      ok: true,
      status: 200,
      context: { userId: "admin-1", permissions: ["products.update"] },
    });
  });

  it("reuses a failed upload job with a new storage object and increments attempts", async () => {
    const productId = "00000000-0000-4000-8000-000000000001";
    const jobId = "00000000-0000-4000-8000-000000000002";
    const jobLookupQuery = queryMock({ data: { id: jobId, status: "FAILED", attempted_count: 1 } });
    const startQuery = queryMock({ data: { id: jobId } });
    const completeQuery = queryMock({ data: { id: jobId } });
    const jobQueries = [
      queryMock(),
      jobLookupQuery,
      startQuery,
      completeQuery,
    ];
    const from = vi.fn((table: string) => {
      if (table === "products") return queryMock({ data: { id: productId, name: "Test product" } });
      if (table === "product_images") return queryMock();
      return jobQueries.shift();
    });
    const upload = vi.fn().mockResolvedValue({ error: null });
    const getPublicUrl = vi.fn((path: string) => ({
      data: { publicUrl: `https://storage.example/${path}` },
    }));
    const storage = {
      listBuckets: vi.fn().mockResolvedValue({ data: [{ id: "product-images", public: true }], error: null }),
      from: vi.fn(() => ({ upload, getPublicUrl })),
    };
    mocks.createSupabaseServiceClient.mockReturnValue({ from, storage });

    const response = await POST(uploadRequest(), { params: Promise.resolve({ productId }) });

    expect(response.status).toBe(201);
    expect(mocks.createSupabaseServiceClient).toHaveBeenCalledWith({ fetchTimeoutMs: 15_000 });
    await expect(response.json()).resolves.toMatchObject({
      data: { jobId, status: "PENDING_APPROVAL" },
    });
    expect(jobLookupQuery.update).not.toHaveBeenCalled();
    expect(startQuery.update).toHaveBeenCalledWith({
      status: "UPLOADING",
      attempted_count: 2,
      error_summary: null,
    });
    expect(completeQuery.update).toHaveBeenCalledWith(expect.objectContaining({
      status: "PENDING_APPROVAL",
      attempted_count: 2,
    }));
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0][0]).toMatch(new RegExp(`/${jobId}-[0-9a-f-]+\\.jpg$`));
  });

  it("marks the active job failed when image storage upload fails", async () => {
    const productId = "00000000-0000-4000-8000-000000000001";
    const jobId = "00000000-0000-4000-8000-000000000002";
    const failureQuery = queryMock();
    const startQuery = queryMock({ data: { id: jobId } });
    const jobQueries = [
      queryMock(),
      queryMock({ data: { id: jobId, status: "QUEUED", attempted_count: 0 } }),
      startQuery,
      failureQuery,
    ];
    const from = vi.fn((table: string) => {
      if (table === "products") return queryMock({ data: { id: productId, name: "Test product" } });
      if (table === "product_images") return queryMock();
      return jobQueries.shift();
    });
    const upload = vi.fn().mockResolvedValue({ error: { message: "storage unavailable" } });
    const storage = {
      listBuckets: vi.fn().mockResolvedValue({ data: [{ id: "product-images", public: true }], error: null }),
      from: vi.fn(() => ({ upload, getPublicUrl: vi.fn() })),
    };
    mocks.createSupabaseServiceClient.mockReturnValue({ from, storage });

    const response = await POST(uploadRequest(), { params: Promise.resolve({ productId }) });

    expect(response.status).toBe(503);
    expect(startQuery.update).toHaveBeenCalledWith({
      status: "UPLOADING",
      attempted_count: 1,
      error_summary: null,
    });
    expect(failureQuery.update).toHaveBeenCalledWith(expect.objectContaining({ status: "FAILED", attempted_count: 1 }));
  });

  it("does not start a second upload while one is already in progress", async () => {
    const productId = "00000000-0000-4000-8000-000000000001";
    const activeJobQuery = queryMock({
      data: { id: "00000000-0000-4000-8000-000000000002", status: "UPLOADING", attempted_count: 1 },
    });
    const jobQueries = [queryMock(), activeJobQuery];
    const from = vi.fn((table: string) => {
      if (table === "products") return queryMock({ data: { id: productId, name: "Test product" } });
      if (table === "product_images") return queryMock();
      return jobQueries.shift();
    });
    const storage = {
      listBuckets: vi.fn().mockResolvedValue({ data: [{ id: "product-images", public: true }], error: null }),
      from: vi.fn(),
    };
    mocks.createSupabaseServiceClient.mockReturnValue({ from, storage });

    const response = await POST(uploadRequest(), { params: Promise.resolve({ productId }) });

    expect(response.status).toBe(409);
    expect(storage.from).not.toHaveBeenCalled();
  });

  it("recovers an interrupted upload only after its stale lease expires", async () => {
    const productId = "00000000-0000-4000-8000-000000000001";
    const jobId = "00000000-0000-4000-8000-000000000002";
    const reclaimQuery = queryMock({ data: { id: jobId } });
    const startQuery = queryMock({ data: { id: jobId } });
    const completeQuery = queryMock({ data: { id: jobId } });
    const jobQueries = [
      queryMock(),
      queryMock({
        data: {
          id: jobId,
          status: "UPLOADING",
          attempted_count: 1,
          updated_at: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
        },
      }),
      reclaimQuery,
      startQuery,
      completeQuery,
    ];
    const from = vi.fn((table: string) => {
      if (table === "products") return queryMock({ data: { id: productId, name: "Test product" } });
      if (table === "product_images") return queryMock();
      return jobQueries.shift();
    });
    const upload = vi.fn().mockResolvedValue({ error: null });
    const storage = {
      listBuckets: vi.fn().mockResolvedValue({ data: [{ id: "product-images", public: true }], error: null }),
      from: vi.fn(() => ({
        upload,
        getPublicUrl: vi.fn((path: string) => ({ data: { publicUrl: `https://storage.example/${path}` } })),
      })),
    };
    mocks.createSupabaseServiceClient.mockReturnValue({ from, storage });

    const response = await POST(uploadRequest(), { params: Promise.resolve({ productId }) });

    expect(response.status).toBe(201);
    expect(reclaimQuery.update).toHaveBeenCalledWith(expect.objectContaining({
      status: "FAILED",
      error_summary: expect.stringContaining("interrupted"),
    }));
    expect(reclaimQuery.lt).toHaveBeenCalledWith("updated_at", expect.any(String));
    expect(startQuery.update).toHaveBeenCalledWith({
      status: "UPLOADING",
      attempted_count: 2,
      error_summary: null,
    });
  });
});
