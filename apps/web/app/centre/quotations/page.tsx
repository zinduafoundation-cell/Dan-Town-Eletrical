import Link from "next/link";
import { ArrowRight, CalendarClock, FilePlus2, FileText, ListChecks, Send, ShieldCheck } from "lucide-react";
import { PortalShell } from "@/app/portal-shell";
import { hasBusinessCenterAccess } from "@/lib/auth/business-center-access";
import { requireAuthorizedPermission } from "@/lib/auth/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { businessDocumentStatuses } from "@/lib/documents/business-document-types";
import type { BusinessDocumentStatus } from "@/lib/documents/business-document-types";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

const quotationBookUrl = "/admin/documents?group=SALES&type=QUOTATION";
const createQuotationUrl = `${quotationBookUrl}#business-document-create`;
const businessDate = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString("en-KE", { timeZone: "Africa/Nairobi" });

export default async function BusinessQuotationDeskPage() {
  const context = await requireAuthorizedPermission("settings.manage");
  if (!(await hasBusinessCenterAccess(context.userId))) redirect("/403");

  const supabase = createSupabaseServiceClient();
  const today = new Date();
  const todayText = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi" }).format(today);
  const nextWeekDate = new Date(`${todayText}T00:00:00Z`);
  nextWeekDate.setUTCDate(nextWeekDate.getUTCDate() + 7);
  const nextWeekText = nextWeekDate.toISOString().slice(0, 10);
  const countByStatus = (status: BusinessDocumentStatus) => supabase.from("business_documents")
    .select("id", { count: "exact", head: true })
    .eq("document_type", "QUOTATION")
    .eq("document_status", status);

  const [
    totalResult,
    draftResult,
    pendingApprovalResult,
    approvedResult,
    sentResult,
    confirmedResult,
    expiringResult,
    followUpsResult,
    recentResult,
  ] = await Promise.all([
    supabase.from("business_documents").select("id", { count: "exact", head: true }).eq("document_type", "QUOTATION"),
    countByStatus("DRAFT"),
    countByStatus("PENDING_APPROVAL"),
    countByStatus("APPROVED"),
    countByStatus("SENT"),
    countByStatus("CONFIRMED"),
    supabase.from("business_documents")
      .select("id", { count: "exact", head: true })
      .eq("document_type", "QUOTATION")
      .in("document_status", ["APPROVED", "SENT"])
      .gte("due_date", todayText)
      .lte("due_date", nextWeekText),
    supabase.from("business_document_followups")
      .select("id", { count: "exact", head: true })
      .eq("status", "PENDING")
      .lte("scheduled_at", today.toISOString()),
    supabase.from("business_documents")
      .select("id,document_number,customer_name,issue_date,due_date,document_status,total,currency,created_at")
      .eq("document_type", "QUOTATION")
      .order("created_at", { ascending: false })
      .limit(8),
  ]);
  const failedQuery = [
    totalResult,
    draftResult,
    pendingApprovalResult,
    approvedResult,
    sentResult,
    confirmedResult,
    expiringResult,
    followUpsResult,
    recentResult,
  ].find((result) => result.error);
  if (failedQuery?.error) {
    console.error("Unable to load the Business Quotation Desk:", failedQuery.error.message);
    throw new Error("Quotation Desk information could not be loaded.");
  }

  const metrics = [
    { label: "Total quotations", value: totalResult.count ?? 0, icon: FileText, href: quotationBookUrl, detail: "All business quotations" },
    { label: "Drafts", value: draftResult.count ?? 0, icon: FilePlus2, href: `${quotationBookUrl}&status=DRAFT`, detail: "Saved, not yet issued" },
    { label: "Awaiting review", value: pendingApprovalResult.count ?? 0, icon: ShieldCheck, href: `${quotationBookUrl}&status=PENDING_APPROVAL`, detail: "Pending internal approval" },
    { label: "Approved", value: approvedResult.count ?? 0, icon: ListChecks, href: `${quotationBookUrl}&status=APPROVED`, detail: "Ready to send" },
    { label: "Sent", value: sentResult.count ?? 0, icon: Send, href: `${quotationBookUrl}&status=SENT`, detail: "Recorded as sent" },
    { label: "Confirmed", value: confirmedResult.count ?? 0, icon: ShieldCheck, href: `${quotationBookUrl}&status=CONFIRMED`, detail: "Confirmed in the document workflow" },
    { label: "Expiring in 7 days", value: expiringResult.count ?? 0, icon: CalendarClock, href: quotationBookUrl, detail: "Approved or sent, with an expiry date" },
    { label: "Follow-ups due", value: followUpsResult.count ?? 0, icon: CalendarClock, href: "/admin/documents/followups", detail: "Pending reminders scheduled by now" },
  ];
  const statusLabels = new Map(businessDocumentStatuses.map((status) => [status.value, status.label]));

  return (
    <PortalShell
      title="Dantown Business Quotation Desk"
      description="A focused workspace for preparing, reviewing, and following up on internal business quotations."
      roles={context.roles}
      permissions={context.permissions}
      links={[
        { label: "Dantown Centre", href: "/centre" },
        { label: "Quotation Desk", href: "/centre/quotations", permission: "settings.manage" },
        { label: "Quotation book", href: quotationBookUrl, permission: "settings.manage" },
        { label: "Follow-ups", href: "/admin/documents/followups", permission: "settings.manage" },
        { label: "All business documents", href: "/admin/documents", permission: "settings.manage" },
      ]}
      wide
    >
      <div className="quotation-desk">
        <section className="quotation-desk-hero">
          <div>
            <p className="eyebrow">Daily sales workflow</p>
            <h2>Move each quotation to its next action.</h2>
            <p>Create a quote, review the pipeline, and keep scheduled follow-ups visible in one place.</p>
          </div>
          <div className="quotation-desk-actions">
            <Link className="button button-primary" href={createQuotationUrl}><FilePlus2 size={17} /> Create quotation</Link>
            <Link className="button button-secondary" href="/admin/documents/followups"><CalendarClock size={16} /> View follow-ups</Link>
          </div>
        </section>

        <section className="quotation-desk-metrics" aria-label="Quotation pipeline">
          {metrics.map(({ label, value, icon: Icon, href, detail }) => (
            <Link className="quotation-desk-metric" href={href} key={label}>
              <span className="quotation-desk-metric-icon"><Icon size={18} /></span>
              <span className="quotation-desk-metric-copy"><small>{label}</small><strong>{value.toLocaleString()}</strong><span>{detail}</span></span>
            </Link>
          ))}
        </section>

        <section className="portal-card quotation-desk-recent">
          <div className="quotation-desk-section-heading">
            <div><p className="eyebrow">Latest activity</p><h2>Recent quotations</h2></div>
            <Link className="text-link" href={quotationBookUrl}>Open quotation book <ArrowRight size={15} /></Link>
          </div>
          {recentResult.data?.length ? (
            <div className="quotation-desk-list">
              {recentResult.data.map((quote) => (
                <article className="quotation-desk-row" key={quote.id}>
                  <div className="quotation-desk-reference">
                    <strong>{quote.document_number}</strong>
                    <span>{quote.customer_name || "Customer not recorded"}</span>
                  </div>
                  <div className="quotation-desk-dates">
                    <span>Issued {businessDate(quote.issue_date)}</span>
                    {quote.due_date && <span>Expires {businessDate(quote.due_date)}</span>}
                  </div>
                  <span className={`quotation-desk-status status-${quote.document_status.toLowerCase()}`}>
                    {statusLabels.get(quote.document_status) ?? quote.document_status}
                  </span>
                  <strong className="quotation-desk-amount">
                    {quote.currency ? `${quote.currency} ` : ""}{Number(quote.total).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </strong>
                </article>
              ))}
            </div>
          ) : (
            <div className="quotation-desk-empty">
              <FileText size={22} />
              <strong>No business quotations yet</strong>
              <p>Create the first quotation to start the internal pipeline. Customer-service quotations remain in the customer account system.</p>
              <Link className="text-link" href={createQuotationUrl}>Create a business quotation <ArrowRight size={15} /></Link>
            </div>
          )}
        </section>

        <p className="quotation-desk-note">
          This view reflects statuses stored by the existing business-document workflow. Separate customer acceptance, rejection, and quotation-to-sale conversion records are not currently available here.
        </p>
      </div>
    </PortalShell>
  );
}
