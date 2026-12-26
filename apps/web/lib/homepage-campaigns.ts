import type { createSupabaseServiceClient } from "@/lib/supabase/server";

export type HomeCampaign = {
  id: string;
  title: string;
  description: string;
  badge: string;
  image_url: string | null;
  mobile_image_url: string | null;
  cta_label: string;
  destination_url: string;
};

type HomeCampaignRecord = Omit<HomeCampaign, "mobile_image_url"> & {
  mobile_image_url?: string | null;
};

type ServiceClient = ReturnType<typeof createSupabaseServiceClient>;

function mapCampaigns(data: HomeCampaignRecord[]): HomeCampaign[] {
  return data.filter((item) => item.image_url).map((item) => ({
    id: item.id,
    title: item.title,
    description: item.description,
    badge: item.badge,
    image_url: item.image_url ?? null,
    mobile_image_url: item.mobile_image_url ?? item.image_url ?? null,
    cta_label: item.cta_label || "Shop now",
    destination_url: item.destination_url,
  }));
}

export async function getHomepageCampaigns(supabase: ServiceClient): Promise<HomeCampaign[]> {
  const now = new Date().toISOString();

  try {
    const { data, error } = await supabase
      .from("storefront_promotions")
      .select("id,title,description,badge,image_url,mobile_image_url,cta_label,destination_url")
      .eq("is_active", true)
      .eq("show_on_homepage", true)
      .not("image_url", "is", null)
      .or(`starts_at.is.null,starts_at.lte.${now}`)
      .or(`ends_at.is.null,ends_at.gte.${now}`)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false })
      .limit(5);

    const errorText = `${error?.code ?? ""} ${error?.message ?? ""}`;
    const isMissingStorefrontTable =
      errorText.includes("storefront_promotions") &&
      (errorText.includes("does not exist") || errorText.includes("not found") || error?.code === "PGRST205");
    const isMissingHomepageColumn =
      errorText.includes("show_on_homepage") &&
      (error?.code === "42703" || error?.code === "PGRST204" || errorText.includes("does not exist") || errorText.includes("not found"));

    if (error && (isMissingStorefrontTable || isMissingHomepageColumn)) {
      return [];
    }

    if (
      error?.message.includes("mobile_image_url") &&
      (error.code === "42703" || error.code === "PGRST204")
    ) {
      console.warn("Homepage campaign schema is missing mobile_image_url; using campaign desktop images instead.");
      const fallback = await supabase
        .from("storefront_promotions")
        .select("id,title,description,badge,image_url,cta_label,destination_url")
        .eq("is_active", true)
        .eq("show_on_homepage", true)
        .not("image_url", "is", null)
        .or(`starts_at.is.null,starts_at.lte.${now}`)
        .or(`ends_at.is.null,ends_at.gte.${now}`)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false })
        .limit(5);
      if (fallback.error) return [];
      return mapCampaigns(fallback.data ?? []);
    }

    if (error) {
      const isFetchFailure = /fetch failed|failed to fetch|network/i.test(errorText);
      if (!isFetchFailure) {
        console.error("Unable to load homepage campaigns:", error.code || error.message || "unknown");
      }
      return [];
    }

    return mapCampaigns(data ?? []);
  } catch {
    return [];
  }
}
