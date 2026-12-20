import { describe, expect, it } from "vitest";
import { safeDiagnosticSummary, summarizeHealth, type HealthCheck } from "./model";

function check(state: HealthCheck["state"]): HealthCheck {
  return {
    id: state,
    area: "database",
    label: "Database connectivity",
    state,
    summary: "Status",
    checkedAt: "2026-12-20T00:00:00.000Z",
    durationMs: 1,
  };
}

describe("system health model", () => {
  it("returns unknown when no checks ran", () => {
    expect(summarizeHealth([])).toBe("unknown");
  });

  it("prioritizes critical failures over degraded checks", () => {
    expect(summarizeHealth([check("degraded"), check("critical")])).toBe("critical");
  });

  it("marks optional or unverified dependencies as degraded", () => {
    expect(summarizeHealth([check("healthy"), check("unknown")])).toBe("degraded");
  });

  it("returns healthy only when every check succeeds", () => {
    expect(summarizeHealth([check("healthy"), check("healthy")])).toBe("healthy");
  });

  it("produces a safe customer-facing summary without raw diagnostics", () => {
    expect(safeDiagnosticSummary("critical", "<Database>\nFailure")).toBe(
      "Database Failure is unavailable. Review server-side diagnostics and restore the dependency.",
    );
  });
});