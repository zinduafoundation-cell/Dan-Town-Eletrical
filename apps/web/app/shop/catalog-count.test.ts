import { getCatalogProductCount, type Database } from "@dantown/database";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

describe("catalog product count", () => {
  it("treats a cancelled request as a fallback instead of logging an error", async () => {
    const abortError = new Error("The operation was aborted.");
    abortError.name = "AbortError";
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      then: (resolve: (result: { count: null; error: Error }) => unknown) =>
        Promise.resolve({ count: null, error: abortError }).then(resolve),
    };
    const client = {
      from: vi.fn(() => query),
    } as unknown as SupabaseClient<Database>;
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(getCatalogProductCount(client)).resolves.toBe(0);
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
