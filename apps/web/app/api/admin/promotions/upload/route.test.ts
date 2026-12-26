import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getPermissionGuard: vi.fn(),
  createSupabaseServiceClient: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({ getPermissionGuard: mocks.getPermissionGuard }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: mocks.createSupabaseServiceClient }));

import { POST } from "./route";

function uploadRequest() {
  const form = new FormData();
  form.set("slot", "desktop");
  return new Request("https://shop.example/api/admin/promotions/upload", { method: "POST", body: form });
}

describe("promotion banner upload permissions", () => {
  beforeEach(() => vi.clearAllMocks());

  it("allows staff with promotion update permission to reach banner validation", async () => {
    mocks.getPermissionGuard.mockImplementation(async (permission: string) => ({
      ok: permission === "promotions.update",
      status: permission === "promotions.update" ? 200 : 403,
      message: "Not allowed.",
      context: { userId: "staff-1" },
    }));

    const response = await POST(uploadRequest());

    expect(response.status).toBe(400);
    expect(mocks.getPermissionGuard.mock.calls.map(([permission]) => permission)).toEqual([
      "promotions.create",
      "promotions.update",
    ]);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("rejects staff without create or update permission", async () => {
    mocks.getPermissionGuard.mockResolvedValue({ ok: false, status: 403, message: "Not allowed." });

    const response = await POST(uploadRequest());

    expect(response.status).toBe(403);
    expect(mocks.getPermissionGuard.mock.calls.map(([permission]) => permission)).toEqual([
      "promotions.create",
      "promotions.update",
    ]);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });
});
