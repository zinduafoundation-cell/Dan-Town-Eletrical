"use client";

import Link from "next/link";
import { useState } from "react";
import type { BusinessDocumentFollowUp } from "@dantown/database";

type FollowUpDocument = {
  id: string;
  document_number: string;
  customer_name: string | null;
  document_status: string;
};

function documentHref(documentNumber: string) {
  const params = new URLSearchParams({ q: documentNumber, group: "SALES", type: "QUOTATION" });
  return `/admin/documents?${params.toString()}`;
}

function formatDate(value: string) {
  return new Date(value).toLocaleString("en-KE", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Nairobi",
  });
}

export function BusinessDocumentFollowUpsDashboard({
  pending,
  resolved,
  documents,
  now,
}: {
  pending: BusinessDocumentFollowUp[];
  resolved: BusinessDocumentFollowUp[];
  documents: Record<string, FollowUpDocument | undefined>;
  now: string;
}) {
  const [pendingRows, setPendingRows] = useState(pending);
  const [resolvedRows, setResolvedRows] = useState(resolved);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  async function resolveFollowUp(followUp: BusinessDocumentFollowUp, status: "COMPLETED" | "CANCELLED") {
    setSavingId(followUp.id);
    setMessage("");
    try {
      const response = await fetch(
        `/api/admin/business-documents/${encodeURIComponent(followUp.business_document_id)}/followups/${encodeURIComponent(followUp.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        },
      );
      const result = await response.json() as { data?: BusinessDocumentFollowUp; error?: string };
      if (!response.ok || !result.data) throw new Error(result.error ?? "Unable to update this follow-up.");
      setPendingRows((current) => current.filter((row) => row.id !== followUp.id));
      setResolvedRows((current) => [result.data!, ...current.filter((row) => row.id !== followUp.id)].slice(0, 50));
      setMessage(`Follow-up marked ${status.toLowerCase()}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to update this follow-up.");
    } finally {
      setSavingId(null);
    }
  }

  const currentTime = new Date(now).getTime();
  const overdue = pendingRows.filter((followUp) => new Date(followUp.scheduled_at).getTime() < currentTime);
  const upcoming = pendingRows.filter((followUp) => new Date(followUp.scheduled_at).getTime() >= currentTime);

  function renderFollowUp(followUp: BusinessDocumentFollowUp, isPending: boolean) {
    const document = documents[followUp.business_document_id];
    return (
      <article className="business-followup-row" key={followUp.id}>
        <div className="business-followup-row-copy">
          <strong>{document?.document_number ?? "Quotation unavailable"}</strong>
          <span>{document?.customer_name || "No customer name"} · {formatDate(followUp.scheduled_at)}</span>
          <p>{followUp.note}</p>
          {followUp.resolution_note && <small>Resolution: {followUp.resolution_note}</small>}
        </div>
        <div className="business-followup-row-actions">
          {document && <Link className="text-link" href={documentHref(document.document_number)}>Open quotation</Link>}
          {isPending && <>
            <button className="button button-secondary" type="button" disabled={savingId !== null} onClick={() => void resolveFollowUp(followUp, "COMPLETED")}>
              {savingId === followUp.id ? "Saving..." : "Complete"}
            </button>
            <button className="button button-secondary" type="button" disabled={savingId !== null} onClick={() => void resolveFollowUp(followUp, "CANCELLED")}>Cancel</button>
          </>}
        </div>
      </article>
    );
  }

  return (
    <div className="business-followups-dashboard">
      <div className="business-followups-toolbar">
        <div>
          <p className="eyebrow">Dantown Centre · Sales</p>
          <h2>Quotation follow-ups</h2>
          <p>These are internal team reminders only. No email, SMS, or WhatsApp messages are sent.</p>
        </div>
        <Link className="button button-secondary" href="/admin/documents?group=SALES&type=QUOTATION">Open quotation book</Link>
      </div>
      {message && <p className="catalog-manager-message" role="status">{message}</p>}
      <div className="business-followups-summary" aria-label="Follow-up totals">
        <article><span>Overdue</span><strong>{overdue.length}</strong></article>
        <article><span>Upcoming</span><strong>{upcoming.length}</strong></article>
        <article><span>Recently resolved</span><strong>{resolvedRows.length}</strong></article>
      </div>
      <section className="business-followups-section">
        <div className="business-document-section-heading"><h3>Overdue</h3><span>{overdue.length}</span></div>
        {overdue.length ? overdue.map((followUp) => renderFollowUp(followUp, true)) : <p>No overdue quotation follow-ups.</p>}
      </section>
      <section className="business-followups-section">
        <div className="business-document-section-heading"><h3>Upcoming</h3><span>{upcoming.length}</span></div>
        {upcoming.length ? upcoming.map((followUp) => renderFollowUp(followUp, true)) : <p>No upcoming quotation follow-ups.</p>}
      </section>
      <section className="business-followups-section">
        <div className="business-document-section-heading"><h3>Recent history</h3><span>{resolvedRows.length}</span></div>
        {resolvedRows.length ? resolvedRows.map((followUp) => renderFollowUp(followUp, false)) : <p>No follow-ups have been completed or cancelled yet.</p>}
      </section>
    </div>
  );
}
