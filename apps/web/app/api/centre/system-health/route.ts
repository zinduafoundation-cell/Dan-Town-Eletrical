import { NextResponse } from "next/server";
import { z } from "zod";
import { getPermissionGuard } from "@/lib/auth/server";
import { hasBusinessCenterAccess } from "@/lib/auth/business-center-access";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { collectSystemHealth } from "@/lib/system-health/checks";
import { summarizeHealth } from "@/lib/system-health/model";
import { persistHealthRun } from "@/lib/system-health/persistence";

export const dynamic = "force-dynamic";

const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("run"), scope: z.enum(["all", "database", "catalogue", "commerce", "customers", "operations", "integrations", "mobile", "security"]).default("all") }),
  z.object({ action: z.literal("repair"), issueId: z.string().uuid(), repairKey: z.literal("reload_postgrest_schema") }),
]);

function safeErrorCode(error: unknown) {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string") {
    return error.code;
  }
  return "unknown";
}

export async function GET() {
  const guard = await getPermissionGuard("settings.manage");
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!(await hasBusinessCenterAccess(guard.context.userId))) return NextResponse.json({ error: "Business Centre access is required." }, { status: 403 });

  try {
    const client = createSupabaseServiceClient();
    const [runs, issues, repairs, alerts] = await Promise.all([
      client.from("system_health_runs").select("id,trigger_source,scope,status,check_count,issue_count,results,duration_ms,created_at").order("created_at", { ascending: false }).limit(20),
      client.from("system_health_issues").select("id,run_id,check_id,area,severity,title,summary,status,repair_key,created_at,resolved_at").order("created_at", { ascending: false }).limit(100),
      client.from("system_repair_attempts").select("id,run_id,issue_id,repair_key,status,verification,error_summary,actor_user_id,started_at,completed_at").order("started_at", { ascending: false }).limit(50),
      client.from("system_health_alerts").select("id,issue_id,severity,title,summary,acknowledged_by,acknowledged_at,created_at").order("created_at", { ascending: false }).limit(50),
    ]);
    const failedQueries = [
      { resource: "runs", error: runs.error },
      { resource: "issues", error: issues.error },
      { resource: "repairs", error: repairs.error },
      { resource: "alerts", error: alerts.error },
    ].filter(({ error }) => error);
    if (failedQueries.length) {
      console.error("SYSTEM HEALTH HISTORY QUERY ERROR", failedQueries.map(({ resource, error }) => ({
        resource,
        code: error?.code ?? "unknown",
      })));
      throw new Error("Health history is temporarily unavailable.");
    }
    return NextResponse.json({ data: { runs: runs.data ?? [], issues: issues.data ?? [], repairs: repairs.data ?? [], alerts: alerts.data ?? [] } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("SYSTEM HEALTH HISTORY ERROR", safeErrorCode(error));
    return NextResponse.json({ error: "Health history is temporarily unavailable." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const guard = await getPermissionGuard("settings.manage");
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!(await hasBusinessCenterAccess(guard.context.userId))) return NextResponse.json({ error: "Business Centre access is required." }, { status: 403 });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(payload);
  if (!parsed.success) return NextResponse.json({ error: "Select a valid check scope or approved repair." }, { status: 400 });

  let client: ReturnType<typeof createSupabaseServiceClient>;
  try {
    client = createSupabaseServiceClient();
  } catch (error) {
    console.error("SYSTEM HEALTH CLIENT ERROR", safeErrorCode(error));
    return NextResponse.json({ error: "Health checks are unavailable because server access is not configured." }, { status: 503 });
  }
  const actorId = guard.context.userId === "dev-bypass-user" ? null : guard.context.userId;
  const startedAt = performance.now();

  if (parsed.data.action === "run") {
    try {
      const checks = await collectSystemHealth(client, parsed.data.scope);
      const durationMs = Math.round(performance.now() - startedAt);
      const runId = await persistHealthRun({ client, checks, scope: parsed.data.scope, actorId, durationMs });
      return NextResponse.json({ data: { runId, status: summarizeHealth(checks), checks, durationMs } }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      console.error("SYSTEM HEALTH RUN ERROR", safeErrorCode(error));
      return NextResponse.json({ error: "The health check could not be saved. No business data was changed." }, { status: 503 });
    }
  }

  const { data: issue, error: issueError } = await client.from("system_health_issues")
    .select("id,run_id,check_id,repair_key,status")
    .eq("id", parsed.data.issueId)
    .maybeSingle();
  if (issueError) {
    console.error("SYSTEM HEALTH REPAIR LOOKUP ERROR", issueError.code ?? "unknown");
    return NextResponse.json({ error: "The repair issue could not be loaded." }, { status: 503 });
  }
  if (!issue || issue.status !== "open" || issue.repair_key !== parsed.data.repairKey) {
    return NextResponse.json({ error: "This issue has no approved safe repair." }, { status: 409 });
  }

  const { data: attempt, error: attemptError } = await client.from("system_repair_attempts").insert({
    run_id: issue.run_id,
    issue_id: issue.id,
    repair_key: parsed.data.repairKey,
    status: "started",
    verification: {},
    actor_user_id: actorId,
    error_summary: null,
  }).select("id").single();
  if (attemptError || !attempt) {
    console.error("SYSTEM HEALTH REPAIR RECORD ERROR", attemptError?.code ?? "unknown");
    return NextResponse.json({ error: "Repair attempt could not be recorded." }, { status: 503 });
  }

  try {
    const { error: repairError } = await client.rpc("request_postgrest_schema_reload");
    if (repairError) throw repairError;
    const checks = await collectSystemHealth(client, "database");
    const repairedCheck = checks.find((check) => check.id === issue.check_id);
    const verified = repairedCheck?.state === "healthy";
    const verification = { checkId: issue.check_id, state: repairedCheck?.state ?? "unknown", checkedAt: new Date().toISOString() };
    const { error: verificationSaveError } = await client.from("system_repair_attempts").update({
      status: verified ? "verified" : "failed",
      verification,
      error_summary: verified ? null : "The verification check still reports a problem.",
      completed_at: new Date().toISOString(),
    }).eq("id", attempt.id);
    if (verificationSaveError) throw verificationSaveError;
    if (!verified) return NextResponse.json({ error: "The repair ran but verification failed. No business data was changed.", verification }, { status: 409 });

    const durationMs = Math.round(performance.now() - startedAt);
    const runId = await persistHealthRun({ client, checks, scope: "database", actorId, durationMs });
    const [{ error: issueUpdateError }, { error: attemptUpdateError }] = await Promise.all([
      client.from("system_health_issues").update({ status: "resolved", resolved_at: new Date().toISOString() }).eq("id", issue.id),
      client.from("system_repair_attempts").update({ run_id: runId }).eq("id", attempt.id),
    ]);
    if (issueUpdateError) throw issueUpdateError;
    if (attemptUpdateError) throw attemptUpdateError;
    return NextResponse.json({ data: { verified: true, runId, verification } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("SYSTEM HEALTH SAFE REPAIR ERROR", safeErrorCode(error));
    try {
      const { error: attemptUpdateError } = await client.from("system_repair_attempts")
        .update({ status: "failed", error_summary: "Safe repair failed; no business data was changed.", completed_at: new Date().toISOString() })
        .eq("id", attempt.id);
      if (attemptUpdateError) console.error("SYSTEM HEALTH REPAIR FAILURE RECORD ERROR", attemptUpdateError.code ?? "unknown");
    } catch (attemptUpdateError) {
      console.error("SYSTEM HEALTH REPAIR FAILURE RECORD ERROR", safeErrorCode(attemptUpdateError));
    }
    return NextResponse.json({ error: "Safe repair failed. No business data was changed." }, { status: 503 });
  }
}
