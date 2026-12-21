import { NextResponse } from "next/server";
import { z } from "zod";
import { getPermissionGuard } from "@/lib/auth/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import {
  canScheduleBusinessDocumentFollowUp,
  createBusinessDocumentFollowUpSchema,
} from "@/lib/documents/business-document-followups";

const followUpFields = "id,business_document_id,scheduled_at,note,status,resolution_note,created_by,resolved_by,resolved_at,created_at,updated_at";

export async function GET(
  _request: Request,
  context: { params: Promise<{ documentId: string }> },
) {
  try {
    const guard = await getPermissionGuard("settings.manage");
    if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
    const { documentId } = await context.params;
    const parsedId = z.string().uuid().safeParse(documentId);
    if (!parsedId.success) return NextResponse.json({ error: "Choose a valid document." }, { status: 400 });

    const { data, error } = await createSupabaseServiceClient().from("business_document_followups")
      .select(followUpFields)
      .eq("business_document_id", parsedId.data)
      .order("scheduled_at", { ascending: false });
    if (error) throw error;
    return NextResponse.json({ data: data ?? [] });
  } catch (error) {
    console.error("Unable to load business document follow-ups:", error);
    return NextResponse.json({ error: "Follow-ups could not be loaded." }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ documentId: string }> },
) {
  try {
    const guard = await getPermissionGuard("settings.manage");
    if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
    const { documentId } = await context.params;
    const parsedId = z.string().uuid().safeParse(documentId);
    if (!parsedId.success) return NextResponse.json({ error: "Choose a valid document." }, { status: 400 });

    let input: unknown;
    try {
      input = await request.json();
    } catch (error) {
      if (error instanceof SyntaxError) return NextResponse.json({ error: "Follow-up details must be valid JSON." }, { status: 400 });
      throw error;
    }
    const parsed = createBusinessDocumentFollowUpSchema.safeParse(input);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the follow-up details." }, { status: 400 });
    if (new Date(parsed.data.scheduledAt).getTime() <= Date.now()) {
      return NextResponse.json({ error: "Choose a follow-up time in the future." }, { status: 400 });
    }

    const supabase = createSupabaseServiceClient();
    const { data: document, error: documentError } = await supabase.from("business_documents")
      .select("id,document_type,document_status")
      .eq("id", parsedId.data)
      .maybeSingle();
    if (documentError) throw documentError;
    if (!document) return NextResponse.json({ error: "Business document not found." }, { status: 404 });
    if (!canScheduleBusinessDocumentFollowUp(document.document_type, document.document_status)) {
      return NextResponse.json({ error: "Follow-ups can only be scheduled for active business quotations." }, { status: 409 });
    }

    const { data, error } = await supabase.from("business_document_followups")
      .insert({
        business_document_id: document.id,
        scheduled_at: parsed.data.scheduledAt,
        note: parsed.data.note,
        created_by: guard.context?.userId === "dev-bypass-user" ? null : guard.context?.userId ?? null,
      })
      .select(followUpFields)
      .single();
    if (error) throw error;
    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    console.error("Unable to schedule business document follow-up:", error);
    return NextResponse.json({ error: "Follow-up could not be scheduled." }, { status: 500 });
  }
}
