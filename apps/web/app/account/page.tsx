import Link from "next/link";
import {
  ArrowRight,
  Bell,
  CircleUserRound,
  FileText,
  Heart,
  Package,
  Quote,
  ShieldCheck,
  Sparkles
} from "lucide-react";
import { getCatalogProducts } from "@dantown/database";
import { requireAuthenticated } from "../../lib/auth/server";
import { hasBusinessCenterAccess } from "@/lib/auth/business-center-access";
import { createSupabaseServerClient, createSupabaseServiceClient } from "../../lib/supabase/server";
import { getDailyQuote } from "../../lib/daily-quote";
import { ProductCard, StorefrontShell } from "@/components/storefront";
import { ResponsiveSidebar, type SidebarSection } from "@/components/navigation/responsive-sidebar";

export const dynamic = "force-dynamic";

const accountLinks = [
  { label: "Overview", href: "/account" },
  { label: "My Profile", href: "/account/profile" },
  { label: "My Purchases", href: "/account/orders" },
  { label: "Electrical Quotations", href: "/account/quotes" },
  { label: "My Projects", href: "/account/projects", status: "Coming soon" },
  { label: "Installation Tracking", href: "/account/installations", status: "Coming soon" },
  { label: "Saved Products", href: "/account/wishlist" },
  { label: "Delivery Addresses", href: "/account/addresses" },
  { label: "Payment Methods", href: "/account/payments" },
  { label: "Receipts & documents", href: "/account/warranty" },
  { label: "Policies", href: "/policies" },
  { label: "Help Centre", href: "/account/support" },
  { label: "Account Preferences", href: "/account/settings" }
];

export default async function AccountPage() {
  const context = await requireAuthenticated();
  const supabase = await createSupabaseServerClient();
  const isDevelopmentBypass = context.userId === "dev-bypass-user";
  const user = isDevelopmentBypass ? null : (await supabase.auth.getUser()).data.user;
  const results = isDevelopmentBypass
    ? null
    : await Promise.all([
        supabase
        .from("profiles")
        .select("full_name, phone, status")
        .eq("id", context.userId)
        .maybeSingle(),
        supabase
        .from("customers")
        .select("id, name, email, phone, customer_type, status")
        .eq("user_id", context.userId)
        .maybeSingle(),
        supabase
        .from("wishlists")
        .select("id")
        .eq("user_id", context.userId)
        .maybeSingle()
      ]);
  if (results?.[0].error) {
    console.error("Unable to load account profile:", results[0].error);
  }
  if (results?.[1].error) {
    console.error("Unable to load account customer record:", results[1].error);
  }
  if (results?.[2].error) {
    console.error("Unable to load account wishlist:", results[2].error);
  }
  const profileData = results && !results[0].error ? results[0].data : null;
  const customerData = results && !results[1].error ? results[1].data : null;
  const wishlist = results && !results[2].error ? results[2].data : null;

  const customer = customerData ?? {
    id: "",
    name: "",
    email: null,
    phone: null,
    customer_type: null,
    status: null
  };
  const profile = profileData ?? { full_name: "", phone: null, status: null };
  let canOpenBusinessCenter = false;
  try {
    canOpenBusinessCenter = await hasBusinessCenterAccess(
      context.userId,
      user?.email ?? customer.email
    );
  } catch (error) {
    console.error("Unable to verify account workspace access:", error);
  }

  const [orderCountResult, quoteCountResult, recentOrdersResult] = customer.id
    ? await Promise.all([
        supabase
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("customer_id", customer.id),
        supabase
          .from("quotations")
          .select("id", { count: "exact", head: true })
          .eq("customer_id", customer.id),
        supabase
          .from("orders")
          .select("id, order_number, total, order_status, payment_status, created_at")
          .eq("customer_id", customer.id)
          .order("created_at", { ascending: false })
          .limit(3)
      ])
    : [
        { count: 0, error: null },
        { count: 0, error: null },
        { data: [], error: null }
      ];
  if (orderCountResult.error) {
    console.error("Unable to load account order count:", orderCountResult.error);
  }
  if (quoteCountResult.error) {
    console.error("Unable to load account quotation count:", quoteCountResult.error);
  }
  if (recentOrdersResult.error) {
    console.error("Unable to load recent account orders:", recentOrdersResult.error);
  }
  const orderCount = orderCountResult.count ?? 0;
  const quoteCount = quoteCountResult.count ?? 0;
  const recentOrders = recentOrdersResult.data ?? [];

  const displayName = profile.full_name || customer.name || "Dantown customer";
  const firstName = displayName.split(" ")[0];
  const initials = displayName
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const savedCount = wishlist
    ? (await supabase
        .from("wishlist_items")
        .select("product_id", { count: "exact", head: true })
        .eq("wishlist_id", wishlist.id)).count ?? 0
    : 0;
  let recommendations: Awaited<ReturnType<typeof getCatalogProducts>> = [];
  try {
    recommendations = await getCatalogProducts(createSupabaseServiceClient(), {
      sort: "featured",
      page: 1,
      pageSize: 3,
      allowFallback: false
    });
  } catch (error) {
    console.error("Unable to load account recommendations:", error);
  }
  const accountIcons: Record<string, string> = {
    Overview: "LayoutDashboard",
    "My Profile": "UserRound",
    "My Purchases": "ShoppingCart",
    "Electrical Quotations": "Quote",
    "My Projects": "BriefcaseBusiness",
    "Installation Tracking": "Wrench",
    "Saved Products": "Heart",
    "Delivery Addresses": "MapPin",
    "Payment Methods": "CreditCard",
    "Receipts & documents": "Receipt",
    Policies: "FileText",
    "Help Centre": "CircleHelp",
    "Account Preferences": "Settings",
    "Dantown Centre": "Store",
    "Manage Centre access": "ShieldCheck"
  };
  const accountSections: SidebarSection[] = [
    {
      label: "My account",
      links: accountLinks.map(({ label, href, status }) => ({
        label,
        href,
        icon: accountIcons[label],
        badge: status
      }))
    },
    {
      label: "Workspace",
      links: [
        ...(canOpenBusinessCenter ? [{ label: "Dantown Centre", href: "/business-center", icon: accountIcons["Dantown Centre"] }] : []),
        ...(context.permissions.includes("users.manage")
          ? [{ label: "Manage Centre access", href: "/admin/business-center-access", icon: accountIcons["Manage Centre access"] }]
          : [])
      ]
    }
  ].filter((section) => section.links.length > 0);

  return (
    <StorefrontShell>
      <main className="account-hub page-shell">
        <div className="account-hub-heading">
          <div>
            <p className="eyebrow">Customer account</p>
            <h1>My Dantown Hub</h1>
            <p>Manage your purchases, electrical projects, quotations, and account preferences.</p>
          </div>
          <Link className="button button-secondary" href="/shop">Shop products <ArrowRight size={16} /></Link>
        </div>

        <div className="account-hub-layout">
          <ResponsiveSidebar
            ariaLabel="Account navigation"
            storageKey="dantown-account-sidebar"
            variant="account"
            sections={accountSections}
            actions={[{ label: "Sign out", href: "/logout", icon: "LogOut" }]}
            header={
              <div className="account-hub-profile">
                <span className="account-avatar">{initials || "D"}</span>
                <strong className="responsive-sidebar-brand-copy">{displayName}</strong>
                <small className="responsive-sidebar-brand-copy">{customer.email || "Email not added yet"}</small>
                {canOpenBusinessCenter && (
                  <Link className="button button-primary responsive-sidebar-brand-copy" href="/centre">
                    Open Dantown Centre
                  </Link>
                )}
                <span className="account-verified responsive-sidebar-brand-copy"><ShieldCheck size={14} /> {profile.status || "Active customer"}</span>
              </div>
            }
          />

          <div className="account-hub-content">
            <section className="account-welcome-panel account-hub-welcome">
              <div>
                <p className="eyebrow">Welcome back, {firstName}.</p>
                <h2>Powering your next connection.</h2>
                <p>“{getDailyQuote()}”</p>
              </div>
              <Sparkles size={38} strokeWidth={1.4} />
            </section>

            <div className="account-hub-stats">
              <HubStat icon={Package} label="Total purchases" value={String(orderCount ?? 0)} href="/account/orders" />
              <HubStat icon={Bell} label="Active orders" value={String(recentOrders?.filter((order) => !["DELIVERED", "COMPLETED", "CANCELLED"].includes(order.order_status)).length ?? 0)} href="/account/orders" />
              <HubStat icon={Quote} label="Pending quotations" value={String(quoteCount ?? 0)} href="/account/quotes" />
              <HubStat icon={Heart} label="Saved products" value={String(savedCount)} href="/account/wishlist" />
            </div>

            <section className="content-panel account-hub-section">
              <div className="account-section-heading">
                <div><p className="eyebrow">Recent purchases</p><h2>Latest orders</h2></div>
                <Link className="text-link" href="/account/orders">View all <ArrowRight size={15} /></Link>
              </div>
              {recentOrders?.length ? (
                <div className="account-order-list">
                  {recentOrders.map((order) => (
                    <article className="account-order-row" key={order.id}>
                      <div><strong>{order.order_number}</strong><small>{new Date(order.created_at).toLocaleDateString("en-KE")}</small></div>
                      <div><strong>KSh {Number(order.total).toLocaleString("en-KE")}</strong><small>{order.order_status} · {order.payment_status}</small></div>
                    </article>
                  ))}
                </div>
              ) : <EmptyLink text="You have no purchases yet." href="/shop" label="Explore electrical products" />}
            </section>

            <div className="account-quick-actions">
              <QuickAction icon={FileText} title="Request a quotation" href="/request-quote" />
              <QuickAction icon={Heart} title="View saved products" href="/account/wishlist" />
              <QuickAction icon={CircleUserRound} title="Update your profile" href="/account/profile" />
              <QuickAction icon={ShieldCheck} title="Contact support" href="/account/support" />
            </div>

            <section className="account-hub-section">
              <div className="account-section-heading"><div><p className="eyebrow">Recommended for you</p><h2>Electrical essentials</h2></div><Link className="text-link" href="/shop">Browse all <ArrowRight size={15} /></Link></div>
              <div className="product-grid catalog-grid">{recommendations.map((product) => <ProductCard key={product.id} product={product} />)}</div>
            </section>
          </div>
        </div>
      </main>
    </StorefrontShell>
  );
}

function HubStat({ icon: Icon, label, value, href }: { icon: typeof Package; label: string; value: string; href: string }) {
  return <Link className="account-hub-stat" href={href}><span><Icon size={18} /></span><small>{label}</small><strong>{value}</strong><ArrowRight size={15} /></Link>;
}

function QuickAction({ icon: Icon, title, href }: { icon: typeof Package; title: string; href: string }) {
  return <Link className="account-quick-action" href={href}><Icon size={18} /><span>{title}</span><ArrowRight size={15} /></Link>;
}

function EmptyLink({ text, href, label }: { text: string; href: string; label: string }) {
  return <div className="account-empty"><p>{text}</p><Link className="text-link" href={href}>{label} <ArrowRight size={15} /></Link></div>;
}
