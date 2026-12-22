import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getPermissionGuard: vi.fn(),
  createSupabaseServiceClient: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({ getPermissionGuard: mocks.getPermissionGuard }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: mocks.createSupabaseServiceClient }));

import { GET, POST } from "./route";

function request(body: Record<string, unknown>) {
  return new Request("https://shop.example/api/admin/product-images", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function queryMock(data: unknown, error: unknown = null) {
  const result = { data, error };
  const chain = vi.fn(() => query);
  const query = {
    select: chain,
    eq: chain,
    in: chain,
    order: chain,
    limit: chain,
    range: chain,
    gt: chain,
    insert: chain,
    update: chain,
    delete: chain,
    maybeSingle: vi.fn().mockResolvedValue(result),
    single: vi.fn().mockResolvedValue(result),
    then: (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return query;
}

function pagedQueryMock(pages: unknown[][]) {
  let pageIndex = 0;
  const result = { data: [], error: null };
  const chain = vi.fn(() => query);
  const query = {
    select: chain,
    eq: chain,
    in: chain,
    order: chain,
    range: vi.fn(() => Promise.resolve({ data: pages[pageIndex++] ?? [], error: null })),
    then: (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return query;
}

describe("bulk product image studio API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getPermissionGuard.mockResolvedValue({ ok: true, status: 200, context: { userId: "admin-1", permissions: ["products.update"] } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects callers without products.update before accessing database", async () => {
    mocks.getPermissionGuard.mockResolvedValue({ ok: false, status: 403, message: "Not allowed." });
    const response = await POST(request({ action: "audit" }));
    expect(response.status).toBe(403);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("rejects malformed image studio actions", async () => {
    const response = await POST(request({ action: "delete_everything" }));
    expect(response.status).toBe(400);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("audits active products beyond Supabase's default 1000-row page", async () => {
    const makeProduct = (index: number) => ({
      id: `product-${index}`,
      name: `Product ${index}`,
      sku: `SKU-${index}`,
      barcode: null,
      slug: `product-${index}`,
      brand_id: null,
      category_id: null,
      manufacturer_part_number: null,
      description: null,
    });
    const productQuery = pagedQueryMock([
      Array.from({ length: 1000 }, (_, index) => makeProduct(index)),
      [makeProduct(1000)],
    ]);
    const imageJob = queryMock([{
      id: "00000000-0000-4000-8000-000000000004",
      product_id: "00000000-0000-4000-8000-000000000005",
      status: "UPLOADING",
      updated_at: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
    }]);
    const from = vi.fn((table: string) => {
      if (table === "products") return productQuery;
      if (table === "product_images") return pagedQueryMock([[]]);
      if (table === "product_image_jobs") return imageJob;
      return queryMock([]);
    });
    mocks.createSupabaseServiceClient.mockReturnValue({ from });

    const response = await GET();
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.data.products).toHaveLength(1001);
    expect(result.data.totals.noImages).toBe(1001);
    expect(result.data.jobs[0].isUploadStale).toBe(true);
    expect(productQuery.range).toHaveBeenNthCalledWith(1, 0, 999);
    expect(productQuery.range).toHaveBeenNthCalledWith(2, 1000, 1999);
  });

  it("marks a batch failed and reports an error when queue insertion fails", async () => {
    const batchId = "00000000-0000-4000-8000-000000000001";
    const productQuery = pagedQueryMock([[
      { id: "00000000-0000-4000-8000-000000000002", name: "Product", sku: "SKU-1", barcode: null, slug: "product", brand_id: null, category_id: null, manufacturer_part_number: null, description: null },
    ]]);
    const productImageQuery = pagedQueryMock([[]]);
    const openJobsQuery = queryMock([]);
    const createBatchQuery = queryMock({ id: batchId });
    const queueJobsQuery = queryMock(null, { message: "insert failed" });
    const failBatchQuery = queryMock(null);
    const jobsQueries = [openJobsQuery, queueJobsQuery];
    const batchesQueries = [createBatchQuery, failBatchQuery];
    const from = vi.fn((table: string) => {
      if (table === "products") return productQuery;
      if (table === "product_images") return productImageQuery;
      if (table === "product_image_jobs") return jobsQueries.shift();
      return batchesQueries.shift();
    });
    mocks.createSupabaseServiceClient.mockReturnValue({ from });

    const response = await POST(request({ action: "enqueue", scope: "missing", limit: 25 }));

    expect(response.status).toBe(503);
    expect(failBatchQuery.update).toHaveBeenCalledWith(expect.objectContaining({ status: "FAILED" }));
  });

  it("queues only one-image products when filling secondary image slots", async () => {
    const missingProductId = "00000000-0000-4000-8000-000000000001";
    const oneImageProductId = "00000000-0000-4000-8000-000000000002";
    const batchId = "00000000-0000-4000-8000-000000000003";
    const productsQuery = pagedQueryMock([[
      { id: missingProductId, name: "Missing", sku: "SKU-1", barcode: null, slug: "missing", brand_id: null, category_id: null, manufacturer_part_number: null, description: null },
      { id: oneImageProductId, name: "One image", sku: "SKU-2", barcode: null, slug: "one-image", brand_id: null, category_id: null, manufacturer_part_number: null, description: null },
    ]]);
    const imagesQuery = pagedQueryMock([[
      { id: "image-1", product_id: oneImageProductId, image_url: "https://images.example/item.webp", alt_text: null, is_primary: true, sort_order: 0 },
    ]]);
    const openJobsQuery = queryMock([]);
    const createBatchQuery = queryMock({ id: batchId });
    const queueJobsQuery = queryMock([{ id: "job-1" }]);
    const updateBatchQuery = queryMock(null);
    const jobQueries = [openJobsQuery, queueJobsQuery];
    const batchQueries = [createBatchQuery, updateBatchQuery];
    const from = vi.fn((table: string) => {
      if (table === "products") return productsQuery;
      if (table === "product_images") return imagesQuery;
      if (table === "product_image_jobs") return jobQueries.shift();
      return batchQueries.shift();
    });
    mocks.createSupabaseServiceClient.mockReturnValue({ from });

    const response = await POST(request({ action: "enqueue", scope: "one_image", limit: 25 }));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({ data: { batchId, queued: 1 } });
    expect(queueJobsQuery.insert).toHaveBeenCalledWith([
      { product_id: oneImageProductId, status: "QUEUED", batch_id: batchId },
    ]);
  });

  it("does not approve a job that is not pending approval", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const eq = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ eq }));
    mocks.createSupabaseServiceClient.mockReturnValue({ from: vi.fn(() => ({ select })) });

    const response = await POST(request({
      action: "approve_job",
      jobId: "00000000-0000-4000-8000-000000000001",
    }));

    expect(response.status).toBe(409);
  });

  it("does not reject a candidate that is no longer awaiting approval", async () => {
    const jobQuery = queryMock(null);
    mocks.createSupabaseServiceClient.mockReturnValue({ from: vi.fn(() => jobQuery) });

    const response = await POST(request({
      action: "reject_job",
      jobId: "00000000-0000-4000-8000-000000000001",
    }));

    expect(response.status).toBe(409);
    expect(jobQuery.update).toHaveBeenCalledWith(expect.objectContaining({ status: "REJECTED" }));
    expect(jobQuery.eq).toHaveBeenCalledWith("status", "PENDING_APPROVAL");
  });

  it("checks a bounded image page and returns a keyset cursor", async () => {
    const cursor = "00000000-0000-4000-8000-000000000001";
    const imageId = "00000000-0000-4000-8000-000000000002";
    const limit = vi.fn().mockResolvedValue({
      data: [{ id: imageId, product_id: "00000000-0000-4000-8000-000000000003", image_url: "https://images.example/item.webp" }],
      error: null,
    });
    const order = vi.fn(() => ({ limit }));
    const gt = vi.fn(() => ({ order }));
    const select = vi.fn(() => ({ order, gt }));
    const from = vi.fn(() => ({ select }));
    mocks.createSupabaseServiceClient.mockReturnValue({ from });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));

    const response = await POST(request({ action: "check_broken", limit: 1, cursor }));

    expect(response.status).toBe(200);
    expect(order).toHaveBeenCalledWith("id", { ascending: true });
    expect(gt).toHaveBeenCalledWith("id", cursor);
    expect(limit).toHaveBeenCalledWith(1);
    await expect(response.json()).resolves.toMatchObject({
      data: { checked: 1, broken: [], nextCursor: imageId },
    });
  });

  it("links an approved candidate once and only then completes its job", async () => {
    const jobId = "00000000-0000-4000-8000-000000000001";
    const productId = "00000000-0000-4000-8000-000000000002";
    const jobs = [
      queryMock({
        id: jobId,
        product_id: productId,
        candidate_url: "https://images.example/item.webp",
        storage_path: null,
        alt_text: "Product photo",
        status: "PENDING_APPROVAL",
        content_hash: "hash",
        source: "administrator-upload",
        source_url: null,
      }),
      queryMock({ id: jobId }),
      queryMock({ batch_id: null }),
    ];
    const images = [
      queryMock(null),
      queryMock(null),
      queryMock({ id: "00000000-0000-4000-8000-000000000003" }),
    ];
    const from = vi.fn((table: string) => table === "product_image_jobs" ? jobs.shift() : images.shift());
    mocks.createSupabaseServiceClient.mockReturnValue({ from, rpc: vi.fn() });

    const response = await POST(request({ action: "approve_job", jobId }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: { approved: true } });
    expect(from).toHaveBeenCalledTimes(6);
  });

  it("reuses an already linked candidate instead of inserting a duplicate", async () => {
    const jobId = "00000000-0000-4000-8000-000000000001";
    const productId = "00000000-0000-4000-8000-000000000002";
    const jobs = [
      queryMock({
        id: jobId,
        product_id: productId,
        candidate_url: "https://images.example/item.webp",
        storage_path: null,
        alt_text: "Product photo",
        status: "PENDING_APPROVAL",
        content_hash: "hash",
        source: "administrator-upload",
        source_url: null,
      }),
      queryMock({ id: jobId }),
      queryMock({ batch_id: null }),
    ];
    const images = [queryMock({ id: "image-existing" }), queryMock({ id: "primary-existing" })];
    const from = vi.fn((table: string) => table === "product_image_jobs" ? jobs.shift() : images.shift());
    mocks.createSupabaseServiceClient.mockReturnValue({ from });

    const response = await POST(request({ action: "approve_job", jobId }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: { approved: true } });
    for (const query of images) expect(query.insert).not.toHaveBeenCalled();
    expect(from).toHaveBeenCalledTimes(5);
  });

  it("does not complete approval when linking the candidate image fails", async () => {
    const jobId = "00000000-0000-4000-8000-000000000001";
    const productId = "00000000-0000-4000-8000-000000000002";
    const jobQuery = queryMock({
      id: jobId,
      product_id: productId,
      candidate_url: "https://images.example/item.webp",
      storage_path: null,
      alt_text: "Product photo",
      status: "PENDING_APPROVAL",
      content_hash: "hash",
      source: "administrator-upload",
      source_url: null,
    });
    const updateQuery = queryMock(null, { message: "insert failed" });
    const jobs = [jobQuery];
    const images = [queryMock(null), queryMock(null), updateQuery];
    const from = vi.fn((table: string) => table === "product_image_jobs" ? jobs.shift() ?? updateQuery : images.shift() ?? updateQuery);
    mocks.createSupabaseServiceClient.mockReturnValue({ from });

    const response = await POST(request({ action: "approve_job", jobId }));

    expect(response.status).toBe(503);
    expect(from.mock.calls.filter(([table]) => table === "product_image_jobs")).toHaveLength(1);
  });
});
