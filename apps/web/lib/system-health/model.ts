export type HealthState = "healthy" | "degraded" | "critical" | "unknown";

export type HealthCheck = {
  id: string;
  area: string;
  label: string;
  state: HealthState;
  summary: string;
  checkedAt: string;
  durationMs: number;
  repairKey?: "reload_postgrest_schema";
};

export function summarizeHealth(checks: HealthCheck[]): HealthState {
  if (!checks.length) return "unknown";
  if (checks.some((check) => check.state === "critical")) return "critical";
  if (checks.some((check) => check.state === "degraded" || check.state === "unknown")) return "degraded";
  return "healthy";
}

export function safeDiagnosticSummary(state: HealthState, label: string): string {
  const safeLabel = label.replace(/[<>]/g, "").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "System check";
  if (state === "healthy") return `${safeLabel} is responding normally.`;
  if (state === "degraded") return `${safeLabel} is available with a limitation. Review configuration or optional service status.`;
  if (state === "critical") return `${safeLabel} is unavailable. Review server-side diagnostics and restore the dependency.`;
  return `${safeLabel} could not be verified.`;
}