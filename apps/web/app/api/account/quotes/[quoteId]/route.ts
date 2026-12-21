import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthorizationContext } from "@/lib/auth/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

const responseSchema = z.object({
  response: z.enum(["ACCEPTED", "REJECTED"]),
}).strict();

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ quoteId: string }> },
) {
  const context = await getAuthorizationContext();
  if (!context) return NextResponse.json({ error: "Sign in to respond to a quotation." }, { status: 401 });
  if (context.userId === "dev-bypass-user") {
    return NextResponse.json({ error: "Quotation responses are unavailable in development bypass mode." }, { status: 409 });
  }

  const { quoteId } = await params;
  if (!z.string().uuid().safeParse(quoteId).success) {
    return NextResponse.json({ error: "Quotation was not found." }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Choose whether to accept or reject this quotation." }, { status: 400 });
  }
  const parsed = responseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose whether to accept or reject this quotation." }, { status: 400 });
  }

  try {
    const supabase = createSupabaseServiceClient();
    const { data: status, error } = await supabase.rpc("respond_to_customer_quotation", {
      target_quotation_id: quoteId,
      actor_user_id: context.userId,
      target_status: parsed.data.response,
    });

    if (error) {
      if (error.code === "P0002") {
        return NextResponse.json({ error: "Quotation was not found." }, { status: 404 });
      }
      if (error.code === "22023") {
        return NextResponse.json({ error: "This quotation is expired or the response is invalid." }, { status: 409 });
      }
      if (error.code === "55000") {
        return NextResponse.json({ error: "This quotation is no longer awaiting a response." }, { status: 409 });
      }
      throw error;
    }

    return NextResponse.json({
      response: status,
      message: status === "ACCEPTED"
        ? "Your quotation acceptance was recorded. This does not place an order or start a payment."
        : "Your quotation rejection was recorded.",
    });
  } catch (error) {
    console.error("CUSTOMER QUOTATION RESPONSE ERROR", error);
    return NextResponse.json({ error: "Unable to record your quotation response." }, { status: 500 });
  }
}
