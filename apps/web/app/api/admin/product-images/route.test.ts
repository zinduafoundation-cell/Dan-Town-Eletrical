import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getPermissionGuard: vi.fn(),
  createSupabaseServiceClient: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({ getPermissionGuard: mocks.getPermissionGuard }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: mocks.createSupabaseServiceClient }));

import { POST } from "./route";

function request(body: Record<string, unknown>) {
  return new Request("https://shop.example/api/admin/product-images", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("bulk product image studio API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getPermissionGuard.mockResolvedValue({ ok: true, status: 200, context: { userId: "admin-1", permissions: ["products.update"] } });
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
});
