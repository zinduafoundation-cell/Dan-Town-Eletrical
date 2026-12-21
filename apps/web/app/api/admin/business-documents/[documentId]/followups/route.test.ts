import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getPermissionGuard: vi.fn(),
  createSupabaseServiceClient: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({ getPermissionGuard: mocks.getPermissionGuard }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: mocks.createSupabaseServiceClient }));

import { GET, POST } from "./route";

const context = { params: Promise.resolve({ documentId: "b2a1ce69-5f88-4635-97e8-849178f175c3" }) };

describe("business document follow-up API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getPermissionGuard.mockResolvedValue({ ok: true, status: 200, context: { userId: "admin-1" } });
  });

  it("rejects callers without settings.manage before database access", async () => {
    mocks.getPermissionGuard.mockResolvedValue({ ok: false, status: 403, message: "Not allowed." });
    const response = await GET(new Request("https://shop.example"), context);
    expect(response.status).toBe(403);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("validates the document ID before loading follow-ups", async () => {
    const response = await GET(new Request("https://shop.example"), { params: Promise.resolve({ documentId: "bad-id" }) });
    expect(response.status).toBe(400);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("validates follow-up content before database access", async () => {
    const response = await POST(
      new Request("https://shop.example", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scheduledAt: "tomorrow", note: "" }) }),
      context,
    );
    expect(response.status).toBe(400);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });
});
