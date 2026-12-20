import { PortalShell } from "@/app/portal-shell";
import { EventExperienceStudio } from "@/components/admin/event-experience-studio";
import { requireAuthorizedPermission } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

export default async function EventExperiencePage() {
  const context = await requireAuthorizedPermission("settings.manage");

  return (
    <PortalShell
      title="Event Experience Engine"
      description="Create, preview, schedule, publish and restore unified Dantown event experiences."
      roles={context.roles}
      permissions={context.permissions}
      links={[
        { label: "Centre", href: "/centre" },
        { label: "Event Experience", href: "/admin/event-experience", permission: "settings.manage" },
        { label: "Promotions", href: "/admin/promotions", permission: "products.update" },
        { label: "Settings", href: "/admin/settings", permission: "settings.manage" },
      ]}
    >
      <EventExperienceStudio />
    </PortalShell>
  );
}
