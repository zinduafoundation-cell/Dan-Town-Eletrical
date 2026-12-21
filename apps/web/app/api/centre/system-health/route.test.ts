import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createSupabaseServiceClient: vi.fn(),
  getPermissionGuard: vi.fn(),
  hasBusinessCenterAccess: vi.fn(),
  collectSystemHealth: vi.fn(),
  persistHealthRun: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({ getPermissionGuard: mocks.getPermissionGuard }));
vi.mock("@/lib/auth/business-center-access", () => ({ hasBusinessCenterAccess: mocks.hasBusinessCenterAccess }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: mocks.createSupabaseServiceClient }));
vi.mock("@/lib/system-health/checks", () => ({ collectSystemHealth: mocks.collectSystemHealth }));
vi.mock("@/lib/system-health/persistence", () => ({ persistHealthRun: mocks.persistHealthRun }));

import { GET, POST } from "./route";

function request(body: string) {
  return new Request("https://example.test/api/centre/system-health", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}

describe("Centre system health API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getPermissionGuard.mockResolvedValue({ ok: true, status: 200, context: { userId: "staff-1", permissions: ["settings.manage"] } });
    mocks.hasBusinessCenterAccess.mockResolvedValue(true);
    mocks.createSupabaseServiceClient.mockReturnValue({});
  });

  it("rejects unauthenticated history reads before accessing Supabase", async () => {
    mocks.getPermissionGuard.mockResolvedValue({ ok: false, status: 401, message: "Authentication required." });
    const response = await GET();
    expect(response.status).toBe(401);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("rejects unauthorized check requests before starting checks", async () => {
    mocks.getPermissionGuard.mockResolvedValue({ ok: false, status: 403, message: "Not allowed." });
    const response = await POST(request(JSON.stringify({ action: "run", scope: "all" })));
    expect(response.status).toBe(403);
    expect(mocks.collectSystemHealth).not.toHaveBeenCalled();
  });

  it("requires Centre allowlist access in addition to the permission", async () => {
    mocks.hasBusinessCenterAccess.mockResolvedValue(false);
    const response = await POST(request(JSON.stringify({ action: "run", scope: "all" })));
    expect(response.status).toBe(403);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON without touching the database", async () => {
    const response = await POST(request("{"));
    expect(response.status).toBe(400);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("rejects unknown repair actions", async () => {
    const response = await POST(request(JSON.stringify({ action: "repair", issueId: "not-an-id", repairKey: "delete_customers" })));
    expect(response.status).toBe(400);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("reports failed check persistence without exposing diagnostic details", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.collectSystemHealth.mockResolvedValue([]);
    mocks.persistHealthRun.mockRejectedValue(Object.assign(new Error("secret connection detail"), { code: "DB_WRITE_FAILED" }));

    const response = await POST(request(JSON.stringify({ action: "run", scope: "all" })));

    expect(response.status).toBe(503);
    expect(log).toHaveBeenCalledWith("SYSTEM HEALTH RUN ERROR", "DB_WRITE_FAILED");
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret connection detail");
    log.mockRestore();
  });
});
