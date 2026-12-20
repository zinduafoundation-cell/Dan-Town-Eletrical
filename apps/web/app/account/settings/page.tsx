import Link from "next/link";
import { ArrowLeft, PlayCircle, Settings } from "lucide-react";
import { StorefrontShell } from "@/components/storefront";
import { CustomerNotificationSettings } from "@/components/account/customer-notification-settings";
import { requireAuthenticated } from "../../../lib/auth/server";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await requireAuthenticated();
  return (
    <StorefrontShell>
      <main className="page-shell account-subpage">
        <Link className="back-link" href="/account"><ArrowLeft size={17} /> Back to My Dantown Hub</Link>
        <section className="account-subpage-card account-data-card">
          <span className="account-subpage-icon"><Settings size={26} /></span>
          <p className="eyebrow">My Dantown Hub</p>
          <h1>Account preferences</h1>
          <p>Choose how operational updates reach you.</p>
          <Link className="text-link" href="/account/settings?intro=1"><PlayCircle size={16} /> Replay the Dantown introduction</Link>
        </section>
        <CustomerNotificationSettings />
      </main>
    </StorefrontShell>
  );
}
