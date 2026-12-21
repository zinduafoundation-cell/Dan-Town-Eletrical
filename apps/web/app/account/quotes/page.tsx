import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { requireAuthenticated } from "../../../lib/auth/server";
import { createSupabaseServerClient } from "../../../lib/supabase/server";
import { StorefrontShell } from "@/components/storefront";
import { formatDateInTimeZone } from "@/lib/ai/document-query";
import { CustomerQuotationCard } from "./customer-quotation-card";

export const dynamic = "force-dynamic";

export default async function AccountQuotesPage() {
  const context = await requireAuthenticated();
  const supabase = await createSupabaseServerClient();
  const { data: customer } = await supabase
    .from("customers")
    .select("id")
    .eq("user_id", context.userId)
    .maybeSingle();

  const { data: quotesData } = customer
    ? await supabase
        .from("quotations")
        .select("id, quote_number, total, subtotal, discount, vat, delivery_fee, status, valid_until, terms, created_at")
        .eq("customer_id", customer.id)
        .order("created_at", { ascending: false })
    : { data: [] };
  const quotes = quotesData ?? [];
  const { data: itemsData, error: itemsError } = quotes.length
    ? await supabase
        .from("quotation_items")
        .select("id, quotation_id, product_name_snapshot, sku_snapshot, quantity, unit_price, line_total")
        .in("quotation_id", quotes.map((quote) => quote.id))
    : { data: [], error: null };
  if (itemsError) console.error("Unable to load customer quotation details:", itemsError.message);
  const itemsByQuotation = new Map<string, NonNullable<typeof itemsData>>();
  for (const item of itemsData ?? []) {
    const items = itemsByQuotation.get(item.quotation_id) ?? [];
    items.push(item);
    itemsByQuotation.set(item.quotation_id, items);
  }
  const businessDate = formatDateInTimeZone(new Date(), "Africa/Nairobi");

  return (
    <StorefrontShell>
      <main className="page-shell account-subpage">
        <Link className="back-link" href="/account"><ArrowLeft size={17} /> Back to My Dantown Hub</Link>
        <section className="account-subpage-card account-data-card">
          <p className="eyebrow">My Dantown Hub</p>
          <h1>Electrical quotations</h1>
          <p>Track your project quotations, approvals, and validity windows.</p>
          {quotes.length ? (
            <div className="account-detail-grid" style={{ marginTop: 20 }}>
              {quotes.map((quote) => {
                const items = itemsByQuotation.get(quote.id) ?? [];
                return (
                  <CustomerQuotationCard
                    key={quote.id}
                    quote={{
                      ...quote,
                      items,
                      canRespond: !itemsError
                        && (quote.status === "SENT" || quote.status === "VIEWED")
                        && (!quote.valid_until || quote.valid_until >= businessDate),
                    }}
                  />
                );
              })}
            </div>
          ) : (
            <div className="empty-state"><h3>No quotes yet.</h3><p>Request a new quote for a project, installation, or bulk order.</p><Link className="button button-primary" href="/request-quote">Request a quotation <ArrowRight size={16} /></Link></div>
          )}
        </section>
      </main>
    </StorefrontShell>
  );
}
