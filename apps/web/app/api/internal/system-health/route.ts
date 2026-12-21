import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { collectSystemHealth } from "@/lib/system-health/checks";
import { safeHealthErrorCode } from "@/lib/system-health/errors";
import { persistHealthRun } from "@/lib/system-health/persistence";
import { summarizeHealth } from "@/lib/system-health/model";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function authorized(request: Request) {
  const expected = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!expected || !provided) return false;
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(provided);
  return expectedBuffer.length === providedBuffer.length && timingSafeEqual(expectedBuffer, providedBuffer);
}

export async function GET(request: Request) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "Scheduled health checks are not configured." }, { status: 503 });
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const startedAt = performance.now();
  try {
    const client = createSupabaseServiceClient();
    const checks = await collectSystemHealth(client, "all");
    const durationMs = Math.round(performance.now() - startedAt);
    const runId = await persistHealthRun({
      client,
      checks,
      scope: "all",
      actorId: null,
      triggerSource: "scheduled",
      durationMs,
    });
    return NextResponse.json({ data: { runId, status: summarizeHealth(checks), checkCount: checks.length, durationMs } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("SCHEDULED SYSTEM HEALTH ERROR", safeHealthErrorCode(error));
    return NextResponse.json({ error: "Scheduled health check could not be completed." }, { status: 503 });
  }
}
