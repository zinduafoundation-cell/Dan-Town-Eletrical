import Link from "next/link";
import { FileText, House, Menu, Plus, ShoppingCart } from "lucide-react";
import type { Permission } from "@dantown/shared";
import type { CentreMetrics } from "@/lib/centre/metrics";

type Props = {
  metrics: Partial<CentreMetrics>;
  can: (permission: Permission) => boolean;
};

export function CentreHome({ metrics, can }: Props) {
  const cards = [
    { label: "Sales today", value: `KSh ${(metrics.revenueToday ?? 0).toLocaleString("en-KE")}`, href: "/admin/orders", permission: "reports.read" as const },
    { label: "Pending orders", value: metrics.pendingOrders ?? 0, href: "/admin/orders", permission: "orders.read" as const },
    { label: "Pending payments", value: metrics.pendingPayments ?? 0, href: "/admin/payments", permission: "payments.read" as const },
    { label: "Low stock", value: metrics.lowStock ?? 0, href: "/admin/inventory", permission: "inventory.read" as const },
  ];
  const tabs = [
    { label: "Home", href: "/centre", Icon: House, show: true },
    { label: "Sell", href: "/pos/new-sale", Icon: ShoppingCart, show: can("orders.read") },
    { label: "New", href: "/admin/documents/new", Icon: Plus, show: can("settings.manage") },
    { label: "Documents", href: "/admin/documents", Icon: FileText, show: can("settings.manage") },
    { label: "More", href: "/centre?tab=more", Icon: Menu, show: true },
  ];

  return (
    <div className="dk-stack">
      {can("settings.manage") && (
        <Link className="dk-primary" href="/admin/documents/new">New quotation or document</Link>
      )}
      <div className="dk-grid">
        {cards.filter((card) => can(card.permission)).map((card) => (
          <Link key={card.label} className="dk-card" href={card.href}>
            <span>{card.label}</span>
            <strong>{card.value}</strong>
          </Link>
        ))}
      </div>
      <nav className="dk-tabs" aria-label="Centre">
        {tabs.filter((tab) => tab.show).map(({ label, href, Icon }) => (
          <Link key={label} href={href}><Icon size={20} aria-hidden />{label}</Link>
        ))}
      </nav>
    </div>
  );
}
