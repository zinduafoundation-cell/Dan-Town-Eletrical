import { describe, expect, it } from "vitest";
import { getSupabaseScriptConfig } from "../../../scripts/supabase-script-config.mjs";

describe("getSupabaseScriptConfig", () => {
  it("reads the script configuration from environment variables", () => {
    expect(
      getSupabaseScriptConfig({
        NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      })
    ).toEqual({
      supabaseUrl: "https://project.supabase.co",
      serviceRoleKey: "test-service-role-key",
    });
  });

  it("rejects a missing service role key", () => {
    expect(() =>
      getSupabaseScriptConfig({ NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co" })
    ).toThrow("SUPABASE_SERVICE_ROLE_KEY must be set");
  });

  it("rejects an invalid Supabase URL", () => {
    expect(() =>
      getSupabaseScriptConfig({
        NEXT_PUBLIC_SUPABASE_URL: "not-a-url",
        SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      })
    ).toThrow("NEXT_PUBLIC_SUPABASE_URL must be a valid URL.");
  });
});
