import { requireAuthorizedPermission } from "@/lib/auth/server";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function NewDocumentPage() {
  await requireAuthorizedPermission("settings.manage");
  redirect("/admin/documents");
}
