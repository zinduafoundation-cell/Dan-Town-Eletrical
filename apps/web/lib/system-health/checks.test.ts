import { afterEach, describe, expect, it, vi } from "vitest";
import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import { collectSystemHealth } from "./checks";

function createClient() {
  const query = {
    select: vi.fn(),
    then: (resolve: (value: { count: number; error: null }) => unknown, reject?: (error: unknown) => unknown) =>
      Promise.resolve({ count: 12, error: null }).then(resolve, reject),
  };
  query.select.mockReturnValue(query);
  return {
    from: vi.fn(() => query),
    auth: { admin: { listUsers: vi.fn().mockResolvedValue({ data: { users: [] }, error: null }) } },
    storage: { listBuckets: vi.fn().mockResolvedValue({ data: [], error: null }) },
  } as unknown as ReturnType<typeof createSupabaseServiceClient>;
}

afterEach(() => vi.unstubAllGlobals());

describe("system health probes", () => {
  it("checks core areas without including environment secrets in results", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const secret = "never-include-this-secret";
    const checks = await collectSystemHealth(createClient(), "all", {
      NODE_ENV: "test",
      NEXT_PUBLIC_APP_URL: "https://shop.example.test",
      NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "public-key",
      SUPABASE_SERVICE_ROLE_KEY: secret,
      PAYSTACK_SECRET_KEY: secret,
      RESEND_API_KEY: secret,
      VAPID_PRIVATE_KEY: secret,
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: "public-vapid-key",
      OPENAI_API_KEY: secret,
    });

    expect(checks.some((check) => check.id === "database.products" && check.state === "healthy")).toBe(true);
    expect(checks.some((check) => check.id === "app.public_routes" && check.state === "healthy")).toBe(true);
    expect(checks.some((check) => check.id === "pwa.assets" && check.state === "healthy")).toBe(true);
    expect(checks.map((check) => JSON.stringify(check)).join(" ")).not.toContain(secret);
    expect(checks.length).toBeGreaterThanOrEqual(10);
    const requestedRoutes = fetchMock.mock.calls
      .map(([url]) => new URL(String(url)).pathname);
    expect(requestedRoutes).toEqual(expect.arrayContaining([
      "/cart",
      "/checkout",
      "/account/quotes",
      "/request-quote",
      "/centre",
      "/pos",
      "/staff",
    ]));
  });

  it("supports scoped checks without probing unrelated services", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
    const checks = await collectSystemHealth(createClient(), "catalogue", {
      NODE_ENV: "test",
      NEXT_PUBLIC_APP_URL: "https://shop.example.test",
      NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "public-key",
      SUPABASE_SERVICE_ROLE_KEY: "server-key",
    });

    expect(checks.every((check) => ["database", "api", "application", "storage"].includes(check.area))).toBe(true);
    expect(checks.some((check) => check.area === "payments")).toBe(false);
  });
});
