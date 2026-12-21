import { PortalShell } from "@/app/portal-shell";
import { SystemHealthDashboard } from "@/components/centre/system-health-dashboard";
import { requireAuthorizedPermission } from "@/lib/auth/server";
import { hasBusinessCenterAccess } from "@/lib/auth/business-center-access";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function SystemHealthPage() {
  const context = await requireAuthorizedPermission("settings.manage");
  if (!(await hasBusinessCenterAccess(context.userId))) redirect("/403");
  return (
    <PortalShell
      title="Security & System Intelligence Centre"
      description="Review live web-security headers, inspect platform health, and verify approved safe repairs."
      roles={context.roles}
      permissions={context.permissions}
      links={[
        { label: "Centre", href: "/centre" },
        { label: "Security Centre", href: "/centre/system-health", permission: "settings.manage" },
        { label: "Settings", href: "/admin/settings", permission: "settings.manage" },
      ]}
      wide
    >
      <SystemHealthDashboard />
    </PortalShell>
  );
}
