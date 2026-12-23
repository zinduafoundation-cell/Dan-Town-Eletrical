import { NextResponse } from "next/server";
import { getPermissionGuard } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

async function requireQuickBooksSettingsAccess() {
  const guard = await getPermissionGuard("settings.manage");

  if (!guard.ok) {
    return NextResponse.json(
      { ok: false, message: guard.message },
      { status: guard.status }
    );
  }

  return null;
}

function notConfiguredResponse() {
  return NextResponse.json(
    { ok: false, message: "QuickBooks integration is not configured for this deployment." },
    { status: 501 }
  );
}

export async function GET() {
  const denied = await requireQuickBooksSettingsAccess();
  return denied ?? notConfiguredResponse();
}

export async function POST() {
  const denied = await requireQuickBooksSettingsAccess();
  return denied ?? notConfiguredResponse();
}
