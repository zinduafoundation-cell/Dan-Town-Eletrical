import { requireAuthenticated } from "../../../lib/auth/server";
import { createSupabaseServerClient } from "../../../lib/supabase/server";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Package } from "lucide-react";
import { StorefrontShell } from "@/components/storefront";

export const dynamic = "force-dynamic";

export default async function AccountOrdersPage() {
  const context = await requireAuthenticated();
  const supabase = await createSupabaseServerClient();
  const { data: customer, error: customerError } = await supabase
    .from("customers")
    .select("id")
    .eq("user_id", context.userId)
    .maybeSingle();
  if (customerError) {
    throw new Error(`Unable to load your customer record from Supabase: ${customerError.message}`);
  }

  const ordersResult = customer
    ? await supabase
        .from("orders")
        .select("id, order_number, total, order_status, payment_status, created_at")
        .eq("customer_id", customer.id)
        .order("created_at", { ascending: false })
    : { data: [], error: null };
  if (ordersResult.error) {
    throw new Error(`Unable to load your orders from Supabase: ${ordersResult.error.message}`);
  }
  const orders = ordersResult.data ?? [];

  return (
    <StorefrontShell>
      <main className="page-shell account-subpage">
        <Link className="back-link" href="/account"><ArrowLeft size={17} /> Back to My Dantown Hub</Link>
        <section className="account-subpage-card account-data-card">
          <span className="account-subpage-icon"><Package size={26} /></span>
          <p className="eyebrow">My Dantown Hub</p>
          <h1>My purchases</h1>
          <p>Track your orders, payment status, and delivery progress in one place.</p>
        {orders.length ? (
          <div className="account-detail-grid" style={{ marginTop: 20 }}>
          {orders.map((order) => (
            <article className="account-address-card" key={order.id}>
              <div>
                <strong>{order.order_number}</strong>
                <small>{new Date(order.created_at).toLocaleDateString()}</small>
              </div>
              <div>
                <strong>KSh {Number(order.total).toLocaleString()}</strong>
                <small>
                  {order.order_status} · {order.payment_status}
                </small>
              </div>
              <Link className="text-link" href={`/account/orders/${order.id}`}>View details <ArrowRight size={14} /></Link>
            </article>
          ))}
          </div>
        ) : (
          <div className="empty-state"><h2>No purchases yet.</h2><p>When you place an order, its status and payment details will appear here.</p><Link className="button button-primary" href="/shop">Shop products <ArrowRight size={16} /></Link></div>
        )}
        </section>
      </main>
    </StorefrontShell>
  );
}
