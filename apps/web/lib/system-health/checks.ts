import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@dantown/database";
import type { HealthCheck, HealthState } from "./model";

export type HealthScope = "all" | "database" | "catalogue" | "commerce" | "customers" | "operations" | "integrations" | "mobile" | "security";

type HealthEnvironment = Record<string, string | undefined>;
type Probe = { error: { code?: string } | null; count?: number | null; degraded?: boolean; note?: string };
type CheckDefinition = {
  id: string;
  area: string;
  label: string;
  scopes: HealthScope[];
  critical?: boolean;
  repairKey?: HealthCheck["repairKey"];
  probe: () => Promise<Probe>;
};

const timeoutMs = 2500;

function stateForFailure(errorCode: string | undefined, critical: boolean): HealthState {
  if (errorCode?.startsWith("PGRST") && errorCode !== "PGRST205") return "degraded";
  return critical ? "critical" : "degraded";
}

async function runCheck(definition: CheckDefinition): Promise<HealthCheck> {
  const checkedAt = new Date().toISOString();
  const startedAt = performance.now();
  try {
    const result = await definition.probe();
    const durationMs = Math.round(performance.now() - startedAt);
    if (result.error) {
      const state = stateForFailure(result.error.code, definition.critical ?? false);
      return {
        id: definition.id,
        area: definition.area,
        label: definition.label,
        state,
        summary: state === "critical" ? `${definition.label} did not respond.` : `${definition.label} could not be fully verified.`,
        checkedAt,
        durationMs,
        ...(definition.repairKey && result.error.code?.startsWith("PGRST") ? { repairKey: definition.repairKey } : {}),
      };
    }
    if (result.degraded) {
      return {
        id: definition.id,
        area: definition.area,
        label: definition.label,
        state: "degraded",
        summary: result.note ?? `${definition.label} is responding more slowly than expected.`,
        checkedAt,
        durationMs,
      };
    }
    return {
      id: definition.id,
      area: definition.area,
      label: definition.label,
      state: "healthy",
      summary: typeof result.count === "number" ? `${result.count.toLocaleString()} records available.` : `${definition.label} is responding normally.`,
      checkedAt,
      durationMs,
    };
  } catch {
    const durationMs = Math.round(performance.now() - startedAt);
    return {
      id: definition.id,
      area: definition.area,
      label: definition.label,
      state: definition.critical ? "critical" : "degraded",
      summary: `${definition.label} could not be reached. Check the service connection.`,
      checkedAt,
      durationMs,
      ...(definition.repairKey ? { repairKey: definition.repairKey } : {}),
    };
  }
}

function tableProbe(client: SupabaseClient<Database>, table: keyof Database["public"]["Tables"]): () => Promise<Probe> {
  return async () => {
    const { count, error } = await client.from(table).select("*", { count: "exact", head: true });
    return { count, error };
  };
}

function endpointOrigin(env: HealthEnvironment) {
  const configured = env.NEXT_PUBLIC_APP_URL;
  const deployment = env.VERCEL_PROJECT_PRODUCTION_URL ?? env.VERCEL_URL;
  const candidate = env.NODE_ENV === "production" ? deployment ?? configured : configured;
  if (!candidate) return null;
  try {
    return new URL(candidate.startsWith("http") ? candidate : `https://${candidate}`).origin;
  } catch {
    return null;
  }
}

function makeDefinitions(client: SupabaseClient<Database>, env: HealthEnvironment): CheckDefinition[] {
  const publicKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const origin = endpointOrigin(env);
  return [
    { id: "database.products", area: "database", label: "Products table", scopes: ["all", "database", "catalogue"], critical: true, repairKey: "reload_postgrest_schema", probe: tableProbe(client, "products") },
    { id: "database.categories", area: "database", label: "Categories table", scopes: ["all", "database", "catalogue"], critical: true, repairKey: "reload_postgrest_schema", probe: tableProbe(client, "categories") },
    { id: "database.inventory", area: "database", label: "Inventory table", scopes: ["all", "database", "catalogue", "operations"], critical: true, repairKey: "reload_postgrest_schema", probe: tableProbe(client, "inventory") },
    { id: "database.orders", area: "database", label: "Orders table", scopes: ["all", "database", "commerce"], critical: true, repairKey: "reload_postgrest_schema", probe: tableProbe(client, "orders") },
    { id: "database.customers", area: "database", label: "Customer records table", scopes: ["all", "database", "customers"], critical: true, repairKey: "reload_postgrest_schema", probe: tableProbe(client, "customers") },
    { id: "database.profiles", area: "database", label: "Profiles table", scopes: ["all", "database", "customers"], critical: true, repairKey: "reload_postgrest_schema", probe: tableProbe(client, "profiles") },
    { id: "database.payments", area: "database", label: "Payments table", scopes: ["all", "database", "commerce"], critical: false, repairKey: "reload_postgrest_schema", probe: tableProbe(client, "payments") },
    { id: "database.promotions", area: "database", label: "Storefront promotions table", scopes: ["all", "database", "catalogue"], critical: false, repairKey: "reload_postgrest_schema", probe: tableProbe(client, "storefront_promotions") },
    { id: "auth.admin", area: "authentication", label: "Supabase Auth service", scopes: ["all", "database", "customers"], critical: true, probe: async () => { const { error } = await client.auth.admin.listUsers({ page: 1, perPage: 1 }); return { error: error ? { code: "AUTH_SERVICE_ERROR" } : null }; } },
    { id: "storage.buckets", area: "storage", label: "Supabase Storage service", scopes: ["all", "database", "catalogue", "integrations"], critical: false, probe: async () => { const { data, error } = await client.storage.listBuckets(); return { error: error ? { code: "STORAGE_ERROR" } : null, count: data?.length ?? 0 }; } },
    { id: "api.public_catalogue", area: "api", label: "Public catalogue API", scopes: ["all", "database", "catalogue"], critical: true, probe: async () => {
      const url = env.NEXT_PUBLIC_SUPABASE_URL;
      if (!url || !publicKey) return { error: { code: "CONFIG_MISSING" } };
      const response = await fetch(`${url.replace(/\/$/, "")}/rest/v1/categories?select=id&limit=1`, {
        headers: { apikey: publicKey, Authorization: `Bearer ${publicKey}` },
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
      return { error: response.ok ? null : { code: `HTTP_${response.status}` } };
    } },
    { id: "environment.supabase", area: "security", label: "Supabase environment configuration", scopes: ["all", "database", "security"], critical: true, probe: async () => ({ error: env.NEXT_PUBLIC_SUPABASE_URL && publicKey && env.SUPABASE_SERVICE_ROLE_KEY ? null : { code: "CONFIG_MISSING" } }) },
    { id: "security.auth_bypass", area: "security", label: "Production authentication bypass", scopes: ["all", "security"], critical: true, probe: async () => ({ error: env.NODE_ENV === "production" && /^(1|true|yes|on)$/i.test(env.NEXT_PUBLIC_ALLOW_AUTH_BYPASS ?? "") ? { code: "AUTH_BYPASS_ENABLED" } : null }) },
    { id: "integration.payments", area: "payments", label: "Payment provider configuration", scopes: ["all", "commerce", "integrations"], critical: false, probe: async () => ({ error: env.PAYSTACK_SECRET_KEY || (env.PESAPAL_CONSUMER_KEY && env.PESAPAL_CONSUMER_SECRET) || (env.PAYWAVE_API_KEY && env.PAYWAVE_API_SECRET) ? null : { code: "PROVIDER_NOT_CONFIGURED" } }) },
    { id: "integration.notifications", area: "notifications", label: "Customer notification providers", scopes: ["all", "customers", "integrations"], critical: false, probe: async () => ({ error: env.RESEND_API_KEY || (env.VAPID_PRIVATE_KEY && env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) ? null : { code: "PROVIDER_NOT_CONFIGURED" } }) },
    { id: "integration.ai", area: "ai", label: "AI provider configuration", scopes: ["all", "integrations"], critical: false, probe: async () => ({ error: env.OPENAI_API_KEY || env.AI_PROVIDER_API_KEY ? null : { code: "PROVIDER_NOT_CONFIGURED" } }) },
    { id: "app.public_routes", area: "application", label: "Critical route availability and performance", scopes: ["all", "catalogue", "commerce"], critical: true, probe: async () => {
      if (!origin) return { error: { code: "APP_ORIGIN_MISSING" } };
      const routes = [
        "/",
        "/shop",
        "/categories",
        "/contact",
        "/cart",
        "/checkout",
        "/account",
        "/account/quotes",
        "/request-quote",
        "/centre",
        "/pos",
        "/staff",
      ];
      const responses = await Promise.all(routes.map(async (path) => {
        const startedAt = performance.now();
        const response = await fetch(new URL(path, origin), {
          method: "HEAD",
          cache: "no-store",
          redirect: "manual",
          signal: AbortSignal.timeout(timeoutMs),
        });
        return { response, durationMs: performance.now() - startedAt };
      }));
      const allAvailable = responses.every(({ response }) => response.status >= 200 && response.status < 400);
      const slowResponse = responses.some(({ durationMs }) => durationMs > 1500);
      return {
        error: allAvailable ? null : { code: "PUBLIC_ROUTE_UNAVAILABLE" },
        count: responses.filter(({ response }) => response.status >= 200 && response.status < 400).length,
        degraded: allAvailable && slowResponse,
        note: "One or more public routes exceeded the 1.5-second response target.",
      };
    } },
    { id: "pwa.assets", area: "mobile", label: "PWA shell assets", scopes: ["all", "mobile"], critical: false, probe: async () => {
      if (!origin) return { error: { code: "APP_ORIGIN_MISSING" } };
      const results = await Promise.all(["/sw.js", "/manifest.json"].map((path) => fetch(new URL(path, origin), { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(timeoutMs) })));
      return { error: results.every((response) => response.ok) ? null : { code: "PWA_ASSET_UNAVAILABLE" }, count: results.filter((response) => response.ok).length };
    } },
  ];
}

export async function collectSystemHealth(
  client: SupabaseClient<Database>,
  scope: HealthScope = "all",
  env: HealthEnvironment = process.env,
): Promise<HealthCheck[]> {
  const definitions = makeDefinitions(client, env).filter((definition) =>
    scope === "all" ? definition.scopes.includes("all") : definition.scopes.includes(scope),
  );
  return Promise.all(definitions.map(runCheck));
}
