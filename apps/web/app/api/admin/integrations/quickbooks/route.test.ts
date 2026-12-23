import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getPermissionGuard: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({
  getPermissionGuard: mocks.getPermissionGuard,
}));

import { GET, POST } from "./route";

describe("QuickBooks admin integration route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("rejects unauthenticated GET requests before revealing integration status", async () => {
    mocks.getPermissionGuard.mockResolvedValue({
      ok: false,
      status: 401,
      message: "Authentication required.",
    });

    const response = await GET();

    expect(mocks.getPermissionGuard).toHaveBeenCalledWith("settings.manage");
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      ok: false,
      message: "Authentication required.",
    });
  });

  it("requires settings permission for POST requests", async () => {
    mocks.getPermissionGuard.mockResolvedValue({
      ok: false,
      status: 403,
      message: "Permission denied.",
    });

    const response = await POST();

    expect(mocks.getPermissionGuard).toHaveBeenCalledWith("settings.manage");
    expect(response.status).toBe(403);
  });

  it("returns the configuration response only after authorization", async () => {
    mocks.getPermissionGuard.mockResolvedValue({ ok: true });

    const response = await GET();

    expect(response.status).toBe(501);
    await expect(response.json()).resolves.toEqual({
      ok: false,
      message: "QuickBooks integration is not configured for this deployment.",
    });
  });
});
