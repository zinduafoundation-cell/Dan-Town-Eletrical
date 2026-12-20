import { describe, expect, it, vi } from "vitest";

describe("workspace password", () => {
  it("verifies the direct environment password", async () => {
    vi.stubEnv("DANTOWN_QUICK_ACCESS_PASSWORD", "Dantown2003@");
    vi.stubEnv("DANTOWN_QUICK_ACCESS_PIN_HASH", "");
    const { verifyQuickAccessPin } = await import("./quick-access");
    await expect(verifyQuickAccessPin("test-direct", "Dantown2003@")).resolves.toMatchObject({ ok: true, locked: false });
  });

  it("verifies Dantown2003@ against the configured scrypt hash", async () => {
    vi.stubEnv("DANTOWN_QUICK_ACCESS_PIN_HASH", "scrypt$95f432a67b2873db084e6ee7a969c860$536b978ba0e796b10ab65867f70cea3956e51e73ab077f0556d689ac36c83125");
    const { verifyQuickAccessPin } = await import("./quick-access");
    await expect(verifyQuickAccessPin("test-user", "Dantown2003@")).resolves.toMatchObject({ ok: true, locked: false });
  });

  it("rejects a different workspace password", async () => {
    vi.stubEnv("DANTOWN_QUICK_ACCESS_PIN_HASH", "scrypt$95f432a67b2873db084e6ee7a969c860$536b978ba0e796b10ab65867f70cea3956e51e73ab077f0556d689ac36c83125");
    const { verifyQuickAccessPin } = await import("./quick-access");
    await expect(verifyQuickAccessPin("test-user-2", "WrongPassword@")).resolves.toMatchObject({ ok: false, locked: false });
  });
});
