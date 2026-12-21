import type { BusinessDocumentFollowUp } from "@dantown/database";
import { PortalShell } from "@/app/portal-shell";
import { BusinessDocumentFollowUpsDashboard } from "@/components/admin/business-document-followups-dashboard";
import { requireAuthorizedPermission } from "@/lib/auth/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function BusinessDocumentFollowUpsPage() {
  const context = await requireAuthorizedPermission("settings.manage");
  const supabase = createSupabaseServiceClient();
  const [pendingResult, resolvedResult] = await Promise.all([
    supabase.from("business_document_followups")
      .select("id,business_document_id,scheduled_at,note,status,resolution_note,created_by,resolved_by,resolved_at,created_at,updated_at")
      .eq("status", "PENDING")
      .order("scheduled_at", { ascending: true })
      .limit(100),
    supabase.from("business_document_followups")
      .select("id,business_document_id,scheduled_at,note,status,resolution_note,created_by,resolved_by,resolved_at,created_at,updated_at")
      .in("status", ["COMPLETED", "CANCELLED"])
      .order("updated_at", { ascending: false })
      .limit(50),
  ]);
  if (pendingResult.error) {
    console.error("Unable to load pending quotation follow-ups:", pendingResult.error.message);
    throw new Error("Pending quotation follow-ups could not be loaded.");
  }
  if (resolvedResult.error) {
    console.error("Unable to load quotation follow-up history:", resolvedResult.error.message);
    throw new Error("Quotation follow-up history could not be loaded.");
  }
  const pending = (pendingResult.data ?? []) as BusinessDocumentFollowUp[];
  const resolved = (resolvedResult.data ?? []) as BusinessDocumentFollowUp[];
  const followUps = [...pending, ...resolved];
  const documentIds = [...new Set(followUps.map((followUp) => followUp.business_document_id))];
  const { data: documents, error: documentError } = documentIds.length
    ? await supabase.from("business_documents")
        .select("id,document_number,customer_name,document_status")
        .in("id", documentIds)
    : { data: [], error: null };
  if (documentError) {
    console.error("Unable to load quotation follow-up documents:", documentError.message);
    throw new Error("Quotation details for follow-ups could not be loaded.");
  }
  const documentById = new Map((documents ?? []).map((document) => [document.id, document]));

  return (
    <PortalShell
      title="Quotation follow-ups."
      description="Review upcoming team reminders, overdue actions, and the audited follow-up history."
      roles={context.roles}
      permissions={context.permissions}
      links={[
        { label: "Dantown Centre", href: "/centre" },
        { label: "Business documents", href: "/admin/documents", permission: "settings.manage" },
        { label: "Quotation follow-ups", href: "/admin/documents/followups", permission: "settings.manage" },
        { label: "Business identity & print settings", href: "/admin/settings/documents", permission: "settings.manage" },
      ]}
      wide
    >
      <BusinessDocumentFollowUpsDashboard
        pending={pending}
        resolved={resolved}
        documents={Object.fromEntries(documentById)}
        now={new Date().toISOString()}
      />
    </PortalShell>
  );
}
