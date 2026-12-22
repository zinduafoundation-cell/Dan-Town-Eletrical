import { PortalShell } from "@/app/portal-shell";
import { QuickDocumentForm } from "@/components/admin/quick-document-form";
import { requireAuthorizedPermission } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

export default async function NewDocumentPage() {
  const context = await requireAuthorizedPermission("settings.manage");
  return (
    <PortalShell
      title="New document."
      description="Fill in the form and save."
      roles={context.roles}
      permissions={context.permissions}
      links={[
        { label: "Dantown Centre", href: "/centre" },
        { label: "Business documents", href: "/admin/documents", permission: "settings.manage" },
      ]}
    >
      <QuickDocumentForm />
    </PortalShell>
  );
}
