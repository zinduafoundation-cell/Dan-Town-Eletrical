"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { Permission, UserRole } from "@dantown/shared";
import { OrderAttentionAlerts } from "@/components/admin/order-attention-alerts";
import { WorkspaceQuickActions } from "@/components/admin/workspace-quick-actions";
import { InstallCentreApp } from "@/components/centre/install-app-button";
import { ResponsiveSidebar, type SidebarSection } from "@/components/navigation/responsive-sidebar";
import { DanTAI } from "@/components/dan-t-ai";

type PortalNavigationItem = {
  label: string;
  href?: string;
  icon: string;
  permission?: Permission;
  permissions?: Permission[];
  disabledReason?: string;
  children?: PortalNavigationItem[];
};

const portalNavigationGroups: PortalNavigationItem[] = [
  {
    label: "Home",
    href: "/centre",
    icon: "Home",
  },
  {
    label: "Promotions",
    href: "/admin/promotions",
    icon: "Store",
    permission: "promotions.read",
  },
  {
    label: "Sell",
    href: "/pos/new-sale",
    icon: "ShoppingCart",
    permission: "orders.read",
  },
  {
    label: "Documents",
    href: "/centre?tab=documents",
    icon: "FileText",
    permission: "settings.manage",
    children: [
      { label: "All Documents", href: "/admin/documents", icon: "FileText", permission: "settings.manage" },
      { label: "Invoices", href: "/admin/documents?group=SALES&type=INVOICE", icon: "Receipt", permission: "settings.manage" },
      { label: "Delivery Notes", href: "/admin/documents?group=INVENTORY&type=DELIVERY_NOTE", icon: "Truck", permission: "settings.manage" },
      { label: "Purchase Orders", href: "/admin/documents?group=PURCHASES&type=PURCHASE_ORDER", icon: "ShoppingCart", permission: "settings.manage" },
      { label: "Receipts", href: "/admin/documents?group=SALES&type=RECEIPT", icon: "Receipt", permission: "settings.manage" },
      { label: "Credit Notes", href: "/admin/documents?group=SALES&type=CREDIT_NOTE", icon: "FileText", permission: "settings.manage" },
      { label: "Quotation Book", href: "/centre/quotations", icon: "Quote", permission: "settings.manage" },
    ],
  },
  {
    label: "Stock",
    href: "/centre?tab=stock",
    icon: "Boxes",
    permission: "inventory.read",
    children: [
      { label: "Inventory", href: "/admin/inventory", icon: "Boxes", permission: "inventory.read" },
      { label: "Stock Movements", href: "/admin/inventory/movements", icon: "History", permission: "inventory.read" },
      { label: "Products", href: "/admin/catalog", icon: "Package", permission: "products.read" },
      { label: "Purchases", href: "/admin/purchases", icon: "ShoppingCart", permission: "inventory.read" },
      { label: "Suppliers", href: "/admin/suppliers", icon: "Truck", permission: "products.read" },
    ],
  },
  {
    label: "Customers",
    href: "/centre?tab=customers",
    icon: "UsersRound",
    permission: "customers.read",
    children: [
      { label: "Customer Directory", href: "/admin/customers", icon: "UsersRound", permission: "customers.read" },
      { label: "Orders", href: "/admin/orders", icon: "ShoppingCart", permission: "orders.read" },
      { label: "Payments", href: "/admin/payments", icon: "CreditCard", permission: "payments.read" },
    ],
  },
  {
    label: "Reports",
    href: "/centre?tab=reports",
    icon: "ChartNoAxesCombined",
    permission: "reports.read",
    children: [
      { label: "Sales Overview", href: "/admin/dashboard", icon: "ChartNoAxesCombined", permission: "reports.read" },
      { label: "Sales Transactions", href: "/admin/orders", icon: "Receipt", permission: "orders.read" },
      { label: "Payment Records", href: "/admin/payments", icon: "CreditCard", permission: "payments.read" },
    ],
  },
  {
    label: "Settings",
    href: "/centre?tab=settings",
    icon: "Settings",
    permission: "settings.manage",
    children: [
      { label: "Business Settings", href: "/admin/settings", icon: "Settings", permission: "settings.manage" },
      { label: "Document Settings", href: "/admin/settings/documents", icon: "FileText", permission: "settings.manage" },
      { label: "Team", href: "/admin/team", icon: "UsersRound", permission: "users.read" },
      { label: "Automation", href: "/admin/automation", icon: "Zap", permission: "automation.read" },
      { label: "System Health", href: "/centre/system-health", icon: "Activity", permission: "settings.manage" },
    ],
  },
];

type PortalShellProps = {
  title: string;
  description: string;
  roles: UserRole[];
  permissions: Permission[];
  links: Array<{
    label: string;
    href: string;
    permission?: Permission;
    roles?: UserRole[];
  }>;
  children: ReactNode;
  showBsk?: boolean;
  wide?: boolean;
};

export function PortalShell({
  title,
  description,
  roles,
  permissions,
  children,
  wide = false
}: PortalShellProps) {
  const navigationGroups = portalNavigationGroups.flatMap((group) => {
    const children = (group.children ?? []).filter(
      (child) =>
        (!child.permission || permissions.includes(child.permission)) &&
        (!child.permissions || child.permissions.every((permission) => permissions.includes(permission)))
    );
    const canShowGroup =
      (!group.permission || permissions.includes(group.permission)) &&
      (!group.permissions || group.permissions.every((permission) => permissions.includes(permission)));
    return canShowGroup ? [children.length ? { ...group, children } : { ...group }] : [];
  });
  const sidebarSections: SidebarSection[] = [
    { label: "Centre", links: navigationGroups }
  ];
  const canAccessPrivateWorkspace =
    roles.includes("ADMIN") ||
    roles.includes("CEO") ||
    ["inventory.read", "users.read", "reports.read"].some((permission) =>
      permissions.includes(permission as Permission)
    );

  return (
    <main className="portal">
      <OrderAttentionAlerts />
      <header className="portal-header">
        <Link className="brand" href="/centre">
          <span className="brand-mark">D</span>
          <span>
            DANTOWN <b>ELECTRICAL</b>
          </span>
        </Link>
        <div className="portal-header-meta">
          <span className="portal-live">
            <i /> Supabase connected
          </span>
          <InstallCentreApp />
          <Link className="portal-header-gateway centre-shop-link" href="/">
            View shop
          </Link>
          <Link className="button button-secondary" href="/logout">
            Sign out
          </Link>
        </div>
      </header>
      <div className={`portal-body${wide ? " portal-body-wide" : ""}`}>
        <ResponsiveSidebar
          ariaLabel="Portal navigation"
          storageKey="dantown-portal-sidebar"
          variant="portal"
          sections={sidebarSections}
          header={
            <Link className="responsive-sidebar-brand-link" href="/centre">
              <span className="brand-mark" aria-hidden="true">D</span>
              <span className="responsive-sidebar-brand-copy">Workspace</span>
            </Link>
          }
        />
        <section className="portal-main">
          <div className="portal-heading">
            <div>
              <p className="eyebrow">Dantown Electrical / Operations</p>
              <h1>{title}</h1>
              <p>{description}</p>
            </div>
            <div className="portal-role">{roles[0] ?? "Team member"}</div>
          </div>
          {canAccessPrivateWorkspace && <WorkspaceQuickActions />}
          {children}
        </section>
      </div>
      <DanTAI />
    </main>
  );
}
