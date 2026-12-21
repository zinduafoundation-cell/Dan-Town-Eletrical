import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getPermissionGuard: vi.fn(),
  createSupabaseServiceClient: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({ getPermissionGuard: mocks.getPermissionGuard }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: mocks.createSupabaseServiceClient }));

import { GET } from "./route";

function request(query: string) {
  return new Request(`https://shop.example/api/admin/business-documents/products?q=${encodeURIComponent(query)}`);
}

describe("business document catalogue search API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getPermissionGuard.mockResolvedValue({ ok: true, status: 200, context: { userId: "admin-1" } });
  });

  it("rejects callers without settings.manage before database access", async () => {
    mocks.getPermissionGuard.mockResolvedValue({ ok: false, status: 403, message: "Not allowed." });
    const response = await GET(request("solar"));
    expect(response.status).toBe(403);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("requires a useful search term before querying product records", async () => {
    const response = await GET(request("a"));
    expect(response.status).toBe(400);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });
});
