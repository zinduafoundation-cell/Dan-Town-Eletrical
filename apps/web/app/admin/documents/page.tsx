import type { BusinessDocument, BusinessDocumentEvent } from "@dantown/database";
import { PortalShell } from "@/app/portal-shell";
import { BusinessDocumentsWorkspace } from "@/components/admin/business-documents-workspace";
import { requireAuthorizedPermission } from "@/lib/auth/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { businessDocumentGroups, businessDocumentStatuses, businessDocumentTypes } from "@/lib/documents/business-document-types";
import { loadBusinessConfiguration } from "@/lib/settings/business-configuration";
import { parseBusinessDocumentDateRange } from "@/lib/documents/business-document-filters";

export const dynamic = "force-dynamic";

export default async function BusinessDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; group?: string | string[]; type?: string | string[]; status?: string | string[]; expired?: string | string[]; year?: string | string[]; from?: string | string[]; to?: string | string[]; sort?: string | string[]; page?: string | string[] }>;
}) {
  const context = await requireAuthorizedPermission("settings.manage");
  const params = await searchParams;
  const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] ?? "" : value ?? "";
  const rawGroup = first(params.group);
  const rawType = first(params.type);
  const rawStatus = first(params.status);
  const expired = first(params.expired) === "1";
  const group = businessDocumentGroups.find((entry) => entry.value === rawGroup)?.value ?? "";
  const type = businessDocumentTypes.find((entry) => entry.value === rawType && (!group || entry.group === group))?.value ?? "";
  const status = businessDocumentStatuses.find((entry) => entry.value === rawStatus)?.value ?? "";
  const yearValue = first(params.year);
  const yearNumber = Number.parseInt(yearValue, 10);
  const year = yearValue && Number.isInteger(yearNumber) && yearNumber >= 2000 && yearNumber <= 2200 ? String(yearNumber) : "";
  const requestedFrom = first(params.from);
  const requestedTo = first(params.to);
  const dateRange = parseBusinessDocumentDateRange(requestedFrom, requestedTo);
  if (!dateRange.ok) throw new Error(dateRange.error);
  const { from, to } = dateRange;
  const sort = first(params.sort) === "oldest" ? "oldest" : "newest";
  const pageValue = Number.parseInt(first(params.page) || "1", 10);
  const page = Number.isInteger(pageValue) && pageValue > 0 ? Math.min(pageValue, 100000) : 1;
  const queryText = first(params.q).trim().replace(/[^a-z\d ._/-]/gi, "").slice(0, 80);
  const pageSize = 50;
  const supabase = createSupabaseServiceClient();
  let query = supabase.from("business_documents")
    .select("id,version,document_number,document_type,document_group,document_title,document_status,counterparty_type,customer_name,customer_contact,issue_date,due_date,payment_method,payment_terms,currency,line_items,subtotal,discount,tax,total,notes,terms_and_conditions,tax_pin,related_reference,related_document_id,prepared_by,checked_by,approved_by,financial_year,created_by,updated_by,created_at", { count: "exact" })
    .order("issue_date", { ascending: sort === "oldest" })
    .order("created_at", { ascending: sort === "oldest" })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (queryText) query = query.or(`document_number.ilike.%${queryText}%,document_title.ilike.%${queryText}%,customer_name.ilike.%${queryText}%,related_reference.ilike.%${queryText}%`);
  if (group) query = query.eq("document_group", group);
  if (type) query = query.eq("document_type", type);
  if (status) query = query.eq("document_status", status);
  if (expired) {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi" }).format(new Date());
    query = query.lt("due_date", today).in("document_status", ["SENT", "APPROVED", "CONFIRMED"]);
  }
  if (year) query = query.eq("financial_year", Number(year));
  if (from) query = query.gte("issue_date", from);
  if (to) query = query.lte("issue_date", to);

  const statisticsQuery = Promise.all([
    supabase.from("business_documents").select("id", { count: "exact", head: true }),
    supabase.from("business_documents").select("id", { count: "exact", head: true }).eq("document_status", "DRAFT"),
    supabase.from("business_documents").select("id", { count: "exact", head: true }).eq("document_status", "PENDING_APPROVAL"),
    supabase.from("business_documents").select("id", { count: "exact", head: true }).eq("document_type", "QUOTATION"),
    supabase.from("business_documents").select("id", { count: "exact", head: true }).eq("document_type", "INVOICE"),
    supabase.from("business_documents").select("id", { count: "exact", head: true }).eq("document_type", "RECEIPT"),
  ]);
  const [{ data: documents, count, error: documentsError }, configuration, statisticsQueries] = await Promise.all([
    query,
    loadBusinessConfiguration(),
    statisticsQuery,
  ]);
  if (documentsError) {
    console.error("Unable to load business documents in Centre:", documentsError.message);
    throw new Error("Business documents could not be loaded. Confirm the database migration is applied.");
  }
  const documentRows = (documents ?? []) as BusinessDocument[];
  const documentIds = documentRows.map((document) => document.id);
  const { data: events, error: eventsError } = documentIds.length
    ? await supabase.from("business_document_events")
        .select("id,business_document_id,event_type,previous_status,new_status,note,actor_id,created_at")
        .in("business_document_id", documentIds)
        .order("created_at", { ascending: false })
    : { data: [], error: null };
  if (eventsError) {
    console.error("Unable to load business document audit history:", eventsError.message);
    throw new Error("Document audit history could not be loaded.");
  }
  const settings = configuration.documentSettings;
  const statisticsError = statisticsQueries.find((result) => result.error)?.error;
  if (statisticsError) {
    console.error("Unable to load business document dashboard statistics:", statisticsError.message);
    throw new Error("Business document dashboard statistics could not be loaded.");
  }
  const statistics = {
    total: statisticsQueries[0].count ?? 0,
    drafts: statisticsQueries[1].count ?? 0,
    awaitingApproval: statisticsQueries[2].count ?? 0,
    quotations: statisticsQueries[3].count ?? 0,
    invoices: statisticsQueries[4].count ?? 0,
    receipts: statisticsQueries[5].count ?? 0,
  };

  return (
    <PortalShell
      title="Business documents."
      description="Create, organize, search, and print real business records under the relevant operating sections."
      roles={context.roles}
      permissions={context.permissions}
      links={[
        { label: "Dantown Centre", href: "/centre" },
        { label: "Business documents", href: "/admin/documents", permission: "settings.manage" },
        { label: "New document", href: "/admin/documents/new", permission: "settings.manage" },
        { label: "Business identity & print settings", href: "/admin/settings/documents", permission: "settings.manage" },
        { label: "Orders", href: "/admin/orders", permission: "orders.read" },
        { label: "Purchases", href: "/admin/purchases", permission: "inventory.read" },
      ]}
    >
      <BusinessDocumentsWorkspace
        initialDocuments={documentRows}
        initialEvents={(events ?? []) as BusinessDocumentEvent[]}
        settings={settings}
        filters={{ q: queryText, group, type, status, expired, year, from, to, sort, page }}
        total={count ?? 0}
        statistics={statistics}
      />
    </PortalShell>
  );
}
