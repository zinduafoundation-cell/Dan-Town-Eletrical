"use client";

import { useEffect, useState } from "react";
import { Activity, AlertTriangle, Bot, CheckCircle2, CircleHelp, Database, Download, RefreshCw, ShieldCheck, Smartphone, Wrench, XCircle } from "lucide-react";
import { summarizeHealth, type HealthCheck, type HealthState } from "@/lib/system-health/model";
import styles from "./system-health-dashboard.module.css";

type HealthRun = { id: string; trigger_source: string; scope: string; status: HealthState; check_count: number; issue_count: number; results: HealthCheck[]; duration_ms: number; created_at: string };
type HealthIssue = { id: string; run_id: string; check_id: string; area: string; severity: "degraded" | "critical"; title: string; summary: string; status: "open" | "resolved" | "accepted"; repair_key: HealthCheck["repairKey"] | null; created_at: string; resolved_at: string | null };
type RepairAttempt = { id: string; repair_key: string; status: string; error_summary: string | null; started_at: string; completed_at: string | null };
type HealthData = { runs: HealthRun[]; issues: HealthIssue[]; repairs: RepairAttempt[]; alerts: Array<{ id: string; issue_id: string | null; title: string; summary: string; severity: "degraded" | "critical"; acknowledged_at: string | null }> };
type LayoutCheck = { id: string; area: string; label: string; state: HealthState; summary: string; checkedAt: string; durationMs: number };
type SecurityHeaderCheck = { id: string; label: string; state: HealthState; summary: string };

const scopes = [
  { id: "all", label: "Full system check", icon: Activity },
  { id: "database", label: "Database & APIs", icon: Database },
  { id: "commerce", label: "Checkout & payments", icon: RefreshCw },
  { id: "customers", label: "Accounts & notifications", icon: ShieldCheck },
  { id: "integrations", label: "Integrations & AI", icon: Bot },
] as const;

function StateIcon({ state }: { state: HealthState }) {
  if (state === "healthy") return <CheckCircle2 aria-hidden="true" />;
  if (state === "critical") return <XCircle aria-hidden="true" />;
  if (state === "degraded") return <AlertTriangle aria-hidden="true" />;
  return <CircleHelp aria-hidden="true" />;
}

function checkCurrentLayout(): LayoutCheck {
  const started = performance.now();
  const viewport = document.documentElement.clientWidth;
  const pageWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  const overflow = pageWidth > viewport + 2;
  const visibleControls = [...document.querySelectorAll<HTMLElement>("a,button,input,select,textarea")].filter((element) => {
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight && style.visibility !== "hidden" && style.display !== "none";
  });
  const unreachable = visibleControls.filter((element) => {
    const rect = element.getBoundingClientRect();
    return rect.right < 0 || rect.left > viewport;
  }).length;
  const state: HealthState = overflow || unreachable ? "degraded" : "healthy";
  return {
    id: "layout.current_viewport",
    area: "mobile",
    label: "Current screen layout",
    state,
    summary: state === "healthy"
      ? `No horizontal overflow or unreachable controls at ${viewport}px.`
      : `${overflow ? `Page is ${pageWidth - viewport}px wider than the ${viewport}px viewport.` : ""}${unreachable ? ` ${unreachable} controls are outside the visible viewport.` : ""}`.trim(),
    checkedAt: new Date().toISOString(),
    durationMs: Math.round(performance.now() - started),
  };
}

export function SystemHealthDashboard() {
  const [data, setData] = useState<HealthData>({ runs: [], issues: [], repairs: [], alerts: [] });
  const [layoutCheck, setLayoutCheck] = useState<LayoutCheck | null>(null);
  const [securityHeaderChecks, setSecurityHeaderChecks] = useState<SecurityHeaderCheck[]>([]);
  const [diagnosis, setDiagnosis] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"issues" | "repairs">("issues");

  async function load() {
    const response = await fetch("/api/centre/system-health", { cache: "no-store" });
    const result = await response.json() as { data?: HealthData; error?: string };
    if (!response.ok || !result.data) throw new Error(result.error ?? "Health history could not be loaded.");
    const policy = response.headers.get("content-security-policy") ?? "";
    const secureContext = window.location.protocol === "https:";
    const framingProtected = policy.includes("frame-ancestors 'none'") || response.headers.get("x-frame-options") === "DENY";
    setSecurityHeaderChecks([
      {
        id: "csp",
        label: "Content Security Policy",
        state: policy.includes("default-src") && policy.includes("object-src 'none'") ? "healthy" : "degraded",
        summary: policy
          ? "A response policy is present; inline scripts remain enabled for current Next.js compatibility."
          : "No enforcing Content-Security-Policy header was returned by this response.",
      },
      {
        id: "nosniff",
        label: "MIME sniffing protection",
        state: response.headers.get("x-content-type-options")?.toLowerCase() === "nosniff" ? "healthy" : "degraded",
        summary: response.headers.get("x-content-type-options") ?? "X-Content-Type-Options is missing.",
      },
      {
        id: "framing",
        label: "Clickjacking protection",
        state: framingProtected ? "healthy" : "degraded",
        summary: framingProtected ? "Framing is denied by the response policy." : "No frame-ancestors or X-Frame-Options protection was detected.",
      },
      {
        id: "hsts",
        label: "HTTPS transport policy",
        state: secureContext
          ? response.headers.has("strict-transport-security") ? "healthy" : "degraded"
          : "unknown",
        summary: secureContext
          ? response.headers.get("strict-transport-security") ?? "Strict-Transport-Security is missing on HTTPS."
          : "Not evaluated on local HTTP; this header is expected only on HTTPS.",
      },
    ]);
    setData(result.data);
  }

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      void load().catch((error) => {
        if (active) setMessage(error instanceof Error ? error.message : "Health history could not be loaded.");
      });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  const latestRun = data.runs[0] ?? null;
  const latestChecks = latestRun?.results ?? [];
  const visibleChecks = layoutCheck ? [...latestChecks, layoutCheck] : latestChecks;
  const overall = layoutCheck ? summarizeHealth(visibleChecks) : latestRun?.status ?? "unknown";
  const openIssues = data.issues.filter((issue) => issue.status === "open");
  const repairableIssues = openIssues.filter((issue) => issue.repair_key);
  const unacknowledgedAlerts = data.alerts.filter((alert) => !alert.acknowledged_at);

  async function runCheck(scope: string) {
    setBusy(true);
    setMessage("");
    setDiagnosis("");
    try {
      const response = await fetch("/api/centre/system-health", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "run", scope }),
      });
      const result = await response.json() as { data?: { status: HealthState; checks: HealthCheck[]; durationMs: number }; error?: string };
      if (!response.ok || !result.data) throw new Error(result.error ?? "The checkup could not be completed.");
      setMessage(`Checkup finished ${result.data.status} in ${result.data.durationMs} ms.`);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The checkup could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  async function applyRepair(issue: HealthIssue) {
    if (!issue.repair_key || !window.confirm(`Apply safe repair for “${issue.title}”? This only reloads PostgREST's schema cache; it does not change business data.`)) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/centre/system-health", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "repair", issueId: issue.id, repairKey: issue.repair_key }),
      });
      const result = await response.json() as { data?: { verified: boolean }; error?: string };
      if (!response.ok || !result.data?.verified) throw new Error(result.error ?? "Repair verification failed. No business data was changed.");
      setMessage("Safe repair verified successfully.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Safe repair failed. No business data was changed.");
    } finally {
      setBusy(false);
    }
  }

  async function askDiagnosticAssistant() {
    const summary = visibleChecks.map((check) => `${check.area}: ${check.label} = ${check.state}. ${check.summary}`).join("\n");
    if (!summary) {
      setMessage("Run a checkup before asking the diagnostic assistant.");
      return;
    }
    setBusy(true);
    setDiagnosis("");
    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ surface: "centre", message: `Act as a read-only system diagnostic assistant. Analyze only this sanitized health-check output. Identify likely causes and recommend tests or safe repairs. Do not claim to have changed data or code.\n\n${summary}` }),
      });
      const result = await response.json() as { answer?: string; error?: string };
      if (!response.ok || !result.answer) throw new Error(result.error ?? "DAN T AI diagnostic assistant is unavailable.");
      setDiagnosis(result.answer);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "DAN T AI diagnostic assistant is unavailable.");
    } finally {
      setBusy(false);
    }
  }

  function exportReport() {
    const report = { generatedAt: new Date().toISOString(), overall, latestRun, layoutCheck, openIssues, repairs: data.repairs };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `dantown-health-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className={styles.dashboard}>
      <section className={styles.hero}>
        <div>
          <p className={styles.eyebrow}>Operations assurance</p>
          <h2>System Health</h2>
          <p>Read-only checks across the app, Supabase, commerce, Centre, integrations, and PWA. Repairs are limited to approved, reversible maintenance.</p>
        </div>
        <div className={`${styles.overall} ${styles[overall]}`} role="status">
          <StateIcon state={overall} />
          <span><small>Overall health</small><strong>{overall}</strong></span>
        </div>
      </section>

      <section className={styles.actions} aria-label="Health check actions">
        {scopes.map(({ id, label, icon: Icon }) => <button key={id} type="button" className={id === "all" ? styles.primaryAction : ""} disabled={busy} onClick={() => void runCheck(id)}><Icon size={16} />{label}</button>)}
        <button type="button" disabled={busy} onClick={() => { const result = checkCurrentLayout(); setLayoutCheck(result); setMessage(result.summary); }}><Smartphone size={16} />Check this layout</button>
        <button type="button" disabled={busy} onClick={() => void askDiagnosticAssistant()}><Bot size={16} />AI diagnosis</button>
        <button type="button" disabled={!latestRun} onClick={exportReport}><Download size={16} />Export report</button>
      </section>

      {message && <p className={styles.message} role="status">{message}</p>}
      {diagnosis && <section className={styles.diagnosis}><div><Bot size={18} /><h3>DAN T AI diagnostic assistant</h3></div><p>{diagnosis}</p><small>Advice only. No business data or configuration was changed.</small></section>}

      <section className={styles.summaryGrid} aria-label="Latest system check summary">
        <article><small>Latest full check</small><strong>{latestRun ? new Date(latestRun.created_at).toLocaleString() : "Not run yet"}</strong></article>
        <article><small>Checks completed</small><strong>{latestRun?.check_count ?? 0}</strong></article>
        <article><small>Open issues</small><strong>{openIssues.length}</strong></article>
        <article><small>Pending safe repairs</small><strong>{repairableIssues.length}</strong></article>
        <article><small>Verified repairs</small><strong>{data.repairs.filter((repair) => repair.status === "verified").length}</strong></article>
        <article><small>Failed repairs</small><strong>{data.repairs.filter((repair) => repair.status === "failed" || repair.status === "rolled_back").length}</strong></article>
        <article><small>Unacknowledged alerts</small><strong>{unacknowledgedAlerts.length}</strong></article>
      </section>

      <section className={styles.panel} aria-labelledby="security-header-heading">
        <header className={styles.panelHeader}>
          <div><p className={styles.eyebrow}>Live response checks</p><h3 id="security-header-heading">Web security headers</h3></div>
          <span>Measured from the protected health API response</span>
        </header>
        {securityHeaderChecks.length ? (
          <div className={styles.checkList}>
            {securityHeaderChecks.map((check) => (
              <article key={check.id} className={styles.checkRow}>
                <span className={`${styles.checkIcon} ${styles[check.state]}`}><StateIcon state={check.state} /></span>
                <div><strong>{check.label}</strong><p>{check.summary}</p></div>
                <small>{check.state}</small>
              </article>
            ))}
          </div>
        ) : <p className={styles.empty}>Security response headers will be checked when the health history loads.</p>}
      </section>

      {unacknowledgedAlerts.length > 0 && <section className={styles.criticalAlerts} role="alert" aria-live="assertive" aria-labelledby="health-alert-heading">
        <div><AlertTriangle aria-hidden="true" /><h3 id="health-alert-heading">Critical system alerts</h3></div>
        {unacknowledgedAlerts.map((alert) => <p key={alert.id}><strong>{alert.title}:</strong> {alert.summary}</p>)}
      </section>}

      <section className={styles.panel}>
        <header className={styles.panelHeader}><div><p className={styles.eyebrow}>Signal overview</p><h3>Latest check results</h3></div><span>{latestRun ? `${latestRun.scope} · ${latestRun.duration_ms} ms` : "No saved checkups"}</span></header>
        {visibleChecks.length ? <div className={styles.checkList}>{visibleChecks.map((check) => <article key={`${check.id}-${check.checkedAt}`} className={styles.checkRow}>
          <span className={`${styles.checkIcon} ${styles[check.state]}`}><StateIcon state={check.state} /></span>
          <div><strong>{check.label}</strong><p>{check.summary}</p></div>
          <small>{check.area}</small>
        </article>)}</div> : <p className={styles.empty}>Run a checkup to create the first system health report.</p>}
      </section>

      <section className={styles.panel}>
        <header className={styles.panelHeader}><div><p className={styles.eyebrow}>Follow-up</p><h3>Issues and repairs</h3></div><div className={styles.tabs}><button type="button" className={view === "issues" ? styles.selectedTab : ""} onClick={() => setView("issues")}>Issues ({openIssues.length})</button><button type="button" className={view === "repairs" ? styles.selectedTab : ""} onClick={() => setView("repairs")}>Repair history ({data.repairs.length})</button></div></header>
        {view === "issues" ? openIssues.length ? <div className={styles.issueList}>{openIssues.map((issue) => <article key={issue.id} className={styles.issueRow}>
          <span className={`${styles.checkIcon} ${styles[issue.severity]}`}><StateIcon state={issue.severity} /></span>
          <div><strong>{issue.title}</strong><p>{issue.summary}</p><small>{issue.area} · {new Date(issue.created_at).toLocaleString()}</small></div>
          {issue.repair_key && <button type="button" disabled={busy} onClick={() => void applyRepair(issue)}><Wrench size={15} />Apply safe repair</button>}
        </article>)}</div> : <p className={styles.empty}>No unresolved issues. Run another checkup after deployment or configuration changes.</p>
          : data.repairs.length ? <div className={styles.issueList}>{data.repairs.map((repair) => <article key={repair.id} className={styles.issueRow}><span className={`${styles.checkIcon} ${styles[repair.status === "verified" ? "healthy" : "degraded"]}`}><StateIcon state={repair.status === "verified" ? "healthy" : "degraded"} /></span><div><strong>{repair.repair_key.replaceAll("_", " ")}</strong><p>{repair.error_summary ?? repair.status}</p><small>{new Date(repair.started_at).toLocaleString()}</small></div></article>)}</div> : <p className={styles.empty}>No repair attempts have been made.</p>}
      </section>
      <p className={styles.disclaimer}>Automatic repairs never edit code, inventory, customer balances, orders, payments, permissions, invoices, or stock. Code fixes must pass tests and deploy through the normal release workflow.</p>
    </div>
  );
}
