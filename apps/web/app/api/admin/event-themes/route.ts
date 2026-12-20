import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthorizedPermission } from "@/lib/auth/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const paletteSchema = z.object({
  primary: z.string().regex(/^#[0-9a-f]{6}$/i),
  primaryDark: z.string().regex(/^#[0-9a-f]{6}$/i),
  primaryLight: z.string().regex(/^#[0-9a-f]{6}$/i),
  secondary: z.string().regex(/^#[0-9a-f]{6}$/i),
  secondaryDark: z.string().regex(/^#[0-9a-f]{6}$/i),
  accent: z.string().regex(/^#[0-9a-f]{6}$/i),
  accentLight: z.string().regex(/^#[0-9a-f]{6}$/i),
  background: z.string().regex(/^#[0-9a-f]{6}$/i),
  surface: z.string().regex(/^#[0-9a-f]{6}$/i),
  elevatedSurface: z.string().regex(/^#[0-9a-f]{6}$/i),
  headingText: z.string().regex(/^#[0-9a-f]{6}$/i),
  bodyText: z.string().regex(/^#[0-9a-f]{6}$/i),
  mutedText: z.string().regex(/^#[0-9a-f]{6}$/i),
  border: z.string().regex(/^#[0-9a-f]{6}$/i),
  success: z.string().regex(/^#[0-9a-f]{6}$/i),
  warning: z.string().regex(/^#[0-9a-f]{6}$/i),
  danger: z.string().regex(/^#[0-9a-f]{6}$/i),
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80),
  description: z.string().trim().max(600).default(""),
  templateKey: z.string().trim().min(1).max(80).default("custom"),
  palette: paletteSchema,
  startsAt: z.string().datetime().nullable().default(null),
  endsAt: z.string().datetime().nullable().default(null),
}).superRefine((value, context) => {
  if (value.startsAt && value.endsAt && value.endsAt < value.startsAt) {
    context.addIssue({ code: "custom", path: ["endsAt"], message: "End date must be after the start date." });
  }
});

const actionSchema = z.object({
  campaignId: z.string().uuid(),
  action: z.enum(["ACTIVATE", "PAUSE", "RESUME", "END", "EMERGENCY_DISABLE", "RESTORE_ORIGINAL"]),
});

export async function GET() {
  try {
    const context = await requireAuthorizedPermission("settings.manage");
    const supabase = createSupabaseServiceClient();
    const [{ data: themes, error: themeError }, { data: campaigns, error: campaignError }, { data: auditLogs, error: auditError }] = await Promise.all([
      supabase.from("event_themes").select("id,slug,name,description,template_key,palette,typography,decorations,settings,status,version,created_at,updated_at").order("updated_at", { ascending: false }),
      supabase.from("event_campaigns").select("id,theme_id,name,slug,status,priority,starts_at,ends_at,emergency_disabled,timezone,config,created_at,updated_at").order("updated_at", { ascending: false }),
      supabase.from("event_audit_logs").select("id,campaign_id,theme_id,action,metadata,actor_user_id,created_at").order("created_at", { ascending: false }).limit(50),
    ]);
    if (themeError || campaignError || auditError) throw themeError ?? campaignError ?? auditError;
    return NextResponse.json({ data: { themes: themes ?? [], campaigns: campaigns ?? [], auditLogs: auditLogs ?? [] }, permissions: context.permissions });
  } catch (error) {
    console.error("Unable to load event themes:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Event themes are unavailable." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await requireAuthorizedPermission("settings.manage");
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the event fields." }, { status: 400 });
    const supabase = createSupabaseServiceClient();
    const context = await requireAuthorizedPermission("settings.manage");
    const { data: theme, error: themeError } = await supabase
      .from("event_themes")
      .insert({
        slug: parsed.data.slug,
        name: parsed.data.name,
        description: parsed.data.description,
        template_key: parsed.data.templateKey,
        palette: parsed.data.palette,
        status: "DRAFT",
        created_by: context.userId === "dev-bypass-user" ? null : context.userId,
      })
      .select()
      .single();
    if (themeError || !theme) throw themeError ?? new Error("The event theme could not be created.");

    const campaignSlug = `${parsed.data.slug}-${Date.now().toString(36)}`;
    const { data: campaign, error: campaignError } = await supabase
      .from("event_campaigns")
      .insert({
        theme_id: theme.id,
        name: parsed.data.name,
        slug: campaignSlug,
        status: "DRAFT",
        starts_at: parsed.data.startsAt,
        ends_at: parsed.data.endsAt,
        timezone: "Africa/Nairobi",
        created_by: context.userId === "dev-bypass-user" ? null : context.userId,
      })
      .select()
      .single();
    if (campaignError) throw campaignError;

    await supabase.from("event_audit_logs").insert({
      campaign_id: campaign.id,
      theme_id: theme.id,
      action: "CREATE_DRAFT",
      metadata: { name: parsed.data.name, templateKey: parsed.data.templateKey },
      actor_user_id: context.userId === "dev-bypass-user" ? null : context.userId,
    });

    return NextResponse.json({ data: { theme, campaign } }, { status: 201 });
  } catch (error) {
    console.error("Unable to create event theme:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Event theme could not be created." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const context = await requireAuthorizedPermission("settings.manage");
    const parsed = actionSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid event action." }, { status: 400 });
    const supabase = createSupabaseServiceClient();

    const { data: campaign, error: campaignError } = await supabase
      .from("event_campaigns")
      .select("id,theme_id,status")
      .eq("id", parsed.data.campaignId)
      .single();
    if (campaignError || !campaign) throw campaignError ?? new Error("Campaign could not be found.");

    if (parsed.data.action === "ACTIVATE") {
      await supabase.from("event_campaigns").update({ status: "PAUSED" }).eq("status", "ACTIVE").neq("id", campaign.id);
      await supabase.from("event_themes").update({ status: "PUBLISHED" }).eq("id", campaign.theme_id);
      await supabase.from("event_campaigns").update({ status: "ACTIVE", emergency_disabled: false }).eq("id", campaign.id);
    } else if (parsed.data.action === "PAUSE") {
      await supabase.from("event_campaigns").update({ status: "PAUSED" }).eq("id", campaign.id);
    } else if (parsed.data.action === "RESUME") {
      await supabase.from("event_campaigns").update({ status: "ACTIVE", emergency_disabled: false }).eq("id", campaign.id);
    } else if (parsed.data.action === "END") {
      await supabase.from("event_campaigns").update({ status: "EXPIRED", ends_at: new Date().toISOString() }).eq("id", campaign.id);
    } else if (parsed.data.action === "EMERGENCY_DISABLE") {
      await supabase.from("event_campaigns").update({ status: "PAUSED", emergency_disabled: true }).eq("id", campaign.id);
    } else {
      await supabase.from("event_campaigns").update({ status: "PAUSED", emergency_disabled: true }).eq("status", "ACTIVE");
    }

    await supabase.from("event_audit_logs").insert({
      campaign_id: campaign.id,
      theme_id: campaign.theme_id,
      action: parsed.data.action,
      metadata: { previousStatus: campaign.status },
      actor_user_id: context.userId === "dev-bypass-user" ? null : context.userId,
    });

    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    console.error("Unable to update event campaign:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Event action could not be completed." }, { status: 500 });
  }
}
