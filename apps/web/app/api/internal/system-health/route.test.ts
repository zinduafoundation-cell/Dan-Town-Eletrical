import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createSupabaseServiceClient: vi.fn(),
  collectSystemHealth: vi.fn(),
  persistHealthRun: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: mocks.createSupabaseServiceClient }));
vi.mock("@/lib/system-health/checks", () => ({ collectSystemHealth: mocks.collectSystemHealth }));
vi.mock("@/lib/system-health/persistence", () => ({ persistHealthRun: mocks.persistHealthRun }));

import { GET } from "./route";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("scheduled system health endpoint", () => {
  it("returns unavailable when CRON_SECRET is not configured", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const response = await GET(new Request("https://example.test/api/internal/system-health"));
    expect(response.status).toBe(503);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("rejects an invalid bearer token before running checks", async () => {
    vi.stubEnv("CRON_SECRET", "expected-secret-value");
    const response = await GET(new Request("https://example.test/api/internal/system-health", {
      headers: { authorization: "Bearer incorrect-secret" },
    }));
    expect(response.status).toBe(401);
    expect(mocks.createSupabaseServiceClient).not.toHaveBeenCalled();
  });

  it("logs only the safe error code when a scheduled health check fails", async () => {
    vi.stubEnv("CRON_SECRET", "expected-secret-value");
    mocks.collectSystemHealth.mockRejectedValue(Object.assign(new Error("secret database detail"), { code: "DB_UNAVAILABLE" }));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await GET(new Request("https://example.test/api/internal/system-health", {
      headers: { authorization: "Bearer expected-secret-value" },
    }));

    expect(response.status).toBe(503);
    expect(log).toHaveBeenCalledWith("SCHEDULED SYSTEM HEALTH ERROR", "DB_UNAVAILABLE");
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret database detail");
    log.mockRestore();
  });
});
