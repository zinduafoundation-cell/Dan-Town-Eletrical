import { NextResponse } from "next/server";
import { z } from "zod";
import { getPermissionGuard } from "@/lib/auth/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { resolveBusinessDocumentFollowUpSchema } from "@/lib/documents/business-document-followups";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ documentId: string; followUpId: string }> },
) {
  try {
    const guard = await getPermissionGuard("settings.manage");
    if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
    const { documentId, followUpId } = await context.params;
    const parsedDocumentId = z.string().uuid().safeParse(documentId);
    const parsedFollowUpId = z.string().uuid().safeParse(followUpId);
    if (!parsedDocumentId.success || !parsedFollowUpId.success) {
      return NextResponse.json({ error: "Choose a valid document follow-up." }, { status: 400 });
    }

    let input: unknown;
    try {
      input = await request.json();
    } catch (error) {
      if (error instanceof SyntaxError) return NextResponse.json({ error: "Follow-up update must be valid JSON." }, { status: 400 });
      throw error;
    }
    const parsed = resolveBusinessDocumentFollowUpSchema.safeParse(input);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Choose a valid follow-up status." }, { status: 400 });

    const { data, error } = await createSupabaseServiceClient().from("business_document_followups")
      .update({
        status: parsed.data.status,
        resolution_note: parsed.data.note,
        resolved_by: guard.context?.userId === "dev-bypass-user" ? null : guard.context?.userId ?? null,
        resolved_at: new Date().toISOString(),
      })
      .eq("id", parsedFollowUpId.data)
      .eq("business_document_id", parsedDocumentId.data)
      .eq("status", "PENDING")
      .select("id,business_document_id,scheduled_at,note,status,resolution_note,created_by,resolved_by,resolved_at,created_at,updated_at")
      .maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: "This follow-up is not pending or could not be found." }, { status: 409 });
    return NextResponse.json({ data });
  } catch (error) {
    console.error("Unable to update business document follow-up:", error);
    return NextResponse.json({ error: "Follow-up could not be updated." }, { status: 500 });
  }
}
