import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getPermissionGuard: vi.fn(),
  createSupabaseServiceClient: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({ getPermissionGuard: mocks.getPermissionGuard }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: mocks.createSupabaseServiceClient }));

import { DELETE, GET, PATCH, POST } from "./route";

function jsonRequest(method: "POST" | "PATCH") {
  return new Request("https://shop.example/api/admin/promotions", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
}

describe("promotion management permissions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getPermissionGuard.mockImplementation(async (permission: string) => ({
      ok: false,
      status: 403,
      message: `Missing ${permission}`,
    }));
  });

  it.each([
    ["GET", () => GET(), "promotions.read"],
    ["POST", () => POST(jsonRequest("POST")), "promotions.create"],
    ["PATCH", () => PATCH(jsonRequest("PATCH")), "promotions.update"],
    ["DELETE", () => DELETE(new Request("https://shop.example/api/admin/promotions?id=00000000-0000-4000-8000-000000000001")), "promotions.delete"],
  ] as const)("requires %s to use the corresponding permission", async (_method, call, permission) => {
    const response = await call();

    expect(response.status).toBe(403);
    expect(mocks.getPermissionGuard).toHaveBeenCalledWith(permission);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });
});
