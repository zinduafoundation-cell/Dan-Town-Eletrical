import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getPermissionGuard: vi.fn(),
  createSupabaseServiceClient: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({ getPermissionGuard: mocks.getPermissionGuard }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: mocks.createSupabaseServiceClient,
}));

import { GET } from "./route";

function request(query = "") {
  return new Request(`https://shop.example/api/admin/business-documents/catalogue${query}`);
}

function makeQuery(result: unknown) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    order: vi.fn(() => query),
    range: vi.fn(() => query),
    ilike: vi.fn(() => query),
    in: vi.fn(() => query),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve),
  };
  return query;
}

describe("business document catalogue API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getPermissionGuard.mockResolvedValue({ ok: true, status: 200, message: "Authorized" });
  });

  it("rejects unauthorized callers before using the service client", async () => {
    mocks.getPermissionGuard.mockResolvedValue({ ok: false, status: 403, message: "Not allowed." });

    const response = await GET(request("?page=1"));

    expect(response.status).toBe(403);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("returns a paged catalogue and its primary product image", async () => {
    const products = makeQuery({
      data: [{ id: "product-1", name: "LED lamp", retail_price: "85.5" }],
      count: 25,
      error: null,
    });
    const images = makeQuery({
      data: [{ product_id: "product-1", image_url: "https://shop.example/lamp.jpg", is_primary: true }],
      error: null,
    });
    mocks.createSupabaseServiceClient.mockReturnValue({
      from: vi.fn((table: string) => table === "products" ? products : images),
    });

    const response = await GET(request("?page=2&q=lamp"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      pages: 2,
      data: [{ id: "product-1", name: "LED lamp", price: 85.5, image: "https://shop.example/lamp.jpg" }],
    });
    expect(products.range).toHaveBeenCalledWith(24, 47);
    expect(products.ilike).toHaveBeenCalledWith("name", "%lamp%");
    expect(images.in).toHaveBeenCalledWith("product_id", ["product-1"]);
  });
});
