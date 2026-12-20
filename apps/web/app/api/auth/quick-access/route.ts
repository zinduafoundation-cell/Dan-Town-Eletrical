import { NextResponse } from "next/server";
import { getPermissionGuard } from "@/lib/auth/server";
import { isQuickAccessEnabled, quickAccessCookie, verifyQuickAccessPin } from "@/lib/auth/quick-access";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const guard = await getPermissionGuard("settings.manage");
  if (!guard.ok) return NextResponse.json({ ok: false, error: guard.message, signInRequired: guard.status === 401 }, { status: guard.status });
  if (!isQuickAccessEnabled()) return NextResponse.json({ ok: false, error: "Quick access is not configured." }, { status: 503 });

  const body = await request.json().catch(() => null) as { pin?: unknown } | null;
  const result = await verifyQuickAccessPin(guard.context!.userId, typeof body?.pin === "string" ? body.pin : "");
  if (!result.ok) return NextResponse.json({ ok: false, locked: result.locked, error: result.locked ? "Too many attempts. Try again later." : "Invalid workspace password." }, { status: result.locked ? 429 : 401 });

  const response = NextResponse.json({ ok: true });
  response.cookies.set(quickAccessCookie(guard.context!.userId));
  return response;
}
