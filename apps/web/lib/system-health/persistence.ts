import type { createSupabaseServiceClient } from "@/lib/supabase/server";
import type { Json } from "@dantown/database";
import { summarizeHealth, type HealthCheck } from "./model";
import type { HealthScope } from "./checks";

type ServiceClient = ReturnType<typeof createSupabaseServiceClient>;

function jsonSafe(value: unknown): Json {
  return JSON.parse(JSON.stringify(value)) as Json;
}

export async function persistHealthRun({
  client,
  checks,
  scope,
  actorId,
  triggerSource = "manual",
  durationMs,
}: {
  client: ServiceClient;
  checks: HealthCheck[];
  scope: HealthScope;
  actorId: string | null;
  triggerSource?: "manual" | "scheduled" | "deployment";
  durationMs: number;
}) {
  const issues = checks.filter((check) => check.state === "critical" || check.state === "degraded");
  const { data: run, error: runError } = await client.from("system_health_runs").insert({
    started_by: actorId,
    trigger_source: triggerSource,
    scope,
    status: summarizeHealth(checks),
    check_count: checks.length,
    issue_count: issues.length,
    results: jsonSafe(checks),
    duration_ms: durationMs,
  }).select("id").single();
  if (runError || !run) throw new Error("Health results could not be saved.");

  const issueIds = issues.map((check) => check.id);
  const { data: existingIssues, error: existingIssueError } = issueIds.length
    ? await client.from("system_health_issues").select("check_id").eq("status", "open").in("check_id", issueIds)
    : { data: [], error: null };
  if (existingIssueError) throw new Error("Existing health issues could not be checked.");
  const existingCheckIds = new Set((existingIssues ?? []).map((issue) => issue.check_id));
  const issueRows = issues.filter((check) => !existingCheckIds.has(check.id)).map((check) => ({
    run_id: run.id,
    check_id: check.id,
    area: check.area,
    severity: check.state === "critical" ? "critical" as const : "degraded" as const,
    title: check.label,
    summary: check.summary,
    status: "open" as const,
    repair_key: check.repairKey ?? null,
  }));
  if (issueRows.length) {
    const { data: savedIssues, error: issueError } = await client.from("system_health_issues").insert(issueRows).select("id,severity,title,summary");
    if (issueError) throw new Error("Health issue records could not be saved.");
    const criticalIssues = (savedIssues ?? []).filter((issue) => issue.severity === "critical");
    const criticalTitles = criticalIssues.map((issue) => issue.title);
    const { data: existingAlerts, error: alertLookupError } = criticalTitles.length
      ? await client.from("system_health_alerts").select("title").is("acknowledged_at", null).in("title", criticalTitles)
      : { data: [], error: null };
    if (alertLookupError) throw new Error("Existing system alerts could not be checked.");
    const existingAlertTitles = new Set((existingAlerts ?? []).map((alert) => alert.title));
    const alerts = criticalIssues.filter((issue) => !existingAlertTitles.has(issue.title)).map((issue) => ({
      issue_id: issue.id,
      severity: issue.severity,
      title: issue.title,
      summary: issue.summary,
    }));
    if (alerts.length) {
      const { error: alertInsertError } = await client.from("system_health_alerts").insert(alerts);
      if (alertInsertError) throw new Error("Critical health alerts could not be saved.");
    }
  }

  const healthyIds = checks.filter((check) => check.state === "healthy").map((check) => check.id);
  if (healthyIds.length) {
    const { error: resolveError } = await client.from("system_health_issues")
      .update({ status: "resolved", resolved_at: new Date().toISOString() })
      .in("check_id", healthyIds)
      .eq("status", "open");
    if (resolveError) throw new Error("Resolved health issues could not be updated.");
  }
  return run.id;
}
