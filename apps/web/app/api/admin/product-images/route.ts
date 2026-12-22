import { NextResponse } from "next/server";
import { z } from "zod";
import { getPermissionGuard } from "@/lib/auth/server";
import { STALE_PRODUCT_IMAGE_UPLOAD_MS } from "@/lib/product-images";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 1000;

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("audit") }),
  z.object({
    action: z.literal("check_broken"),
    limit: z.number().int().min(1).max(100).default(50),
    cursor: z.string().uuid().optional(),
  }),
  z.object({ action: z.literal("enqueue"), scope: z.enum(["missing", "one_image", "all_products"]).default("missing"), limit: z.number().int().min(1).max(100).default(100) }),
  z.object({ action: z.literal("pause_batch"), batchId: z.string().uuid() }),
  z.object({ action: z.literal("resume_batch"), batchId: z.string().uuid() }),
  z.object({ action: z.literal("reject_job"), jobId: z.string().uuid(), reason: z.string().trim().max(500).optional() }),
  z.object({ action: z.literal("approve_job"), jobId: z.string().uuid() }),
]);

async function fetchActiveProducts(supabase: ReturnType<typeof createSupabaseServiceClient>) {
  const products = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("products")
      .select("id,name,sku,barcode,slug,short_description,description,category_id,brand_id,manufacturer_part_number")
      .eq("is_active", true)
      .eq("status", "ACTIVE")
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error("The active product catalogue could not be loaded.");
    products.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return products;
  }
}

async function fetchProductImages(
  supabase: ReturnType<typeof createSupabaseServiceClient>,
  productIds?: string[],
) {
  if (productIds && productIds.length === 0) return [];
  const productIdChunks = productIds
    ? Array.from({ length: Math.ceil(productIds.length / 500) }, (_, index) => productIds.slice(index * 500, (index + 1) * 500))
    : [undefined];
  const images = [];

  for (const productIdChunk of productIdChunks) {
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const baseQuery = supabase.from("product_images").select("id,product_id,image_url,alt_text,is_primary,sort_order");
      const imageQuery = productIdChunk ? baseQuery.in("product_id", productIdChunk) : baseQuery;
      const { data, error } = await imageQuery
        .order("id", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) throw new Error("Product image records could not be loaded.");
      images.push(...(data ?? []));
      if (!data || data.length < PAGE_SIZE) break;
    }
  }
  return images;
}

async function audit(supabase: ReturnType<typeof createSupabaseServiceClient>) {
  const [products, imageRows, jobsResult, batchesResult] = await Promise.all([
    fetchActiveProducts(supabase),
    fetchProductImages(supabase),
    supabase.from("product_image_jobs").select("id,product_id,status,source,source_url,candidate_url,thumbnail_url,alt_text,match_confidence,duplicate_of,attempted_count,error_summary,approved_at,created_at,updated_at").order("updated_at", { ascending: false }).limit(200),
    supabase.from("product_image_batch_runs").select("id,scope,status,batch_size,total_products,processed_products,approved_products,rejected_products,failed_products,started_at,completed_at,updated_at").order("started_at", { ascending: false }).limit(20),
  ]);
  if (jobsResult.error || batchesResult.error) throw new Error("Image jobs or batch history could not be loaded.");
  const jobs = jobsResult.data;
  const batches = batchesResult.data;

  const imagesByProduct = new Map<string, typeof imageRows>();
  for (const image of imageRows) {
    const list = imagesByProduct.get(image.product_id) ?? [];
    list.push(image);
    imagesByProduct.set(image.product_id, list);
  }
  const urlOwners = new Map<string, string[]>();
  for (const image of imageRows) {
    const key = image.image_url.trim().toLowerCase();
    urlOwners.set(key, [...(urlOwners.get(key) ?? []), image.product_id]);
  }

  const auditProducts = products.map((product) => {
    const images = imagesByProduct.get(product.id) ?? [];
    const uniqueUrls = new Set(images.map((image) => image.image_url.trim().toLowerCase()));
    const duplicateUrls = images.filter((image) => (urlOwners.get(image.image_url.trim().toLowerCase())?.length ?? 0) > 1);
    const status = images.length === 0 ? "no_images" : uniqueUrls.size === 1 && images.length === 1 ? "one_image" : "multiple_images";
    return {
      id: product.id,
      name: product.name,
      sku: product.sku,
      barcode: product.barcode,
      slug: product.slug,
      brandId: product.brand_id,
      categoryId: product.category_id,
      manufacturerPartNumber: product.manufacturer_part_number,
      description: product.description,
      imageCount: images.length,
      status,
      duplicateUrlCount: duplicateUrls.length,
      primaryImage: images.find((image) => image.is_primary)?.image_url ?? images[0]?.image_url ?? null,
    };
  });
  const totals = {
    noImages: auditProducts.filter((product) => product.status === "no_images").length,
    oneImage: auditProducts.filter((product) => product.status === "one_image").length,
    multipleImages: auditProducts.filter((product) => product.status === "multiple_images").length,
    duplicateUrls: auditProducts.filter((product) => product.duplicateUrlCount > 0).length,
  };
  const auditedJobs = (jobs ?? []).map((job) => ({
    ...job,
    isUploadStale: job.status === "UPLOADING"
      && Date.now() - Date.parse(job.updated_at) >= STALE_PRODUCT_IMAGE_UPLOAD_MS,
  }));
  return { totals, products: auditProducts, jobs: auditedJobs, batches: batches ?? [] };
}

async function checkBrokenUrls(supabase: ReturnType<typeof createSupabaseServiceClient>, limit: number, cursor?: string) {
  const imageQuery = supabase
    .from("product_images")
    .select("id,product_id,image_url");
  const filteredQuery = cursor ? imageQuery.gt("id", cursor) : imageQuery;
  const { data: rows, error } = await filteredQuery.order("id", { ascending: true }).limit(limit);
  if (error) throw error;
  const broken: Array<{ id: string; productId: string; imageUrl: string }> = [];
  const imageRows = rows ?? [];
  for (let start = 0; start < imageRows.length; start += 10) {
    await Promise.all(imageRows.slice(start, start + 10).map(async (row) => {
      if (!/^https?:\/\//i.test(row.image_url)) {
        broken.push({ id: row.id, productId: row.product_id, imageUrl: row.image_url });
        return;
      }
      try {
        const response = await fetch(row.image_url, {
          method: "HEAD",
          redirect: "follow",
          signal: AbortSignal.timeout(4000),
          cache: "no-store",
        });
        if (!response.ok) broken.push({ id: row.id, productId: row.product_id, imageUrl: row.image_url });
      } catch {
        broken.push({ id: row.id, productId: row.product_id, imageUrl: row.image_url });
      }
    }));
  }
  return {
    checked: imageRows.length,
    broken,
    nextCursor: imageRows.length === limit ? imageRows[imageRows.length - 1]?.id ?? null : null,
  };
}

export async function GET() {
  const guard = await getPermissionGuard("products.update");
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  try {
    const data = await audit(createSupabaseServiceClient());
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The bulk image audit is temporarily unavailable." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const guard = await getPermissionGuard("products.update");
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }); }
  const parsed = actionSchema.safeParse(payload);
  if (!parsed.success) return NextResponse.json({ error: "Choose a valid image studio action." }, { status: 400 });

  const supabase = createSupabaseServiceClient();
  const actorId = guard.context.userId === "dev-bypass-user" ? null : guard.context.userId;

  try {
    if (parsed.data.action === "audit") {
      return NextResponse.json({ data: await audit(supabase) });
    }
    if (parsed.data.action === "check_broken") {
      return NextResponse.json({ data: await checkBrokenUrls(supabase, parsed.data.limit, parsed.data.cursor) });
    }

    if (parsed.data.action === "enqueue") {
      const scope = parsed.data.scope;
      const allProducts = await fetchActiveProducts(supabase);
      const productIds = allProducts.map((product) => product.id);
      const imageRows = await fetchProductImages(supabase, productIds);
      const imageCounts = new Map<string, number>();
      for (const image of imageRows) imageCounts.set(image.product_id, (imageCounts.get(image.product_id) ?? 0) + 1);
      const candidates = allProducts.filter((product) => {
        const count = imageCounts.get(product.id) ?? 0;
        return scope === "missing" ? count === 0 : scope === "one_image" ? count === 1 : true;
      }).slice(0, parsed.data.limit);
      const candidateIds = candidates.map((product) => product.id);
      const { data: openJobs, error: openJobsError } = candidateIds.length
        ? await supabase
            .from("product_image_jobs")
            .select("product_id")
            .in("product_id", candidateIds)
            .in("status", ["QUEUED", "DISCOVERING", "PENDING_APPROVAL", "APPROVED", "UPLOADING", "PAUSED"])
        : { data: [], error: null };
      if (openJobsError) throw openJobsError;
      const openProductIds = new Set((openJobs ?? []).map((job) => job.product_id));
      const uniqueCandidates = candidates.filter((product) => !openProductIds.has(product.id));
      const completedAt = uniqueCandidates.length === 0 ? new Date().toISOString() : null;
      const { data: batch, error: batchError } = await supabase.from("product_image_batch_runs").insert({
        scope,
        status: completedAt ? "COMPLETED" : "RUNNING",
        batch_size: parsed.data.limit,
        total_products: uniqueCandidates.length,
        processed_products: 0,
        approved_products: 0,
        rejected_products: 0,
        failed_products: 0,
        actor_user_id: actorId,
        completed_at: completedAt,
      }).select("id").single();
      if (batchError || !batch) throw batchError ?? new Error("Batch could not be created.");

      if (uniqueCandidates.length === 0) {
        return NextResponse.json({ data: { batchId: batch.id, queued: 0 } }, { status: 201 });
      }

      const { data: queuedJobs, error: queueError } = await supabase
        .from("product_image_jobs")
        .insert(uniqueCandidates.map((product) => ({ product_id: product.id, status: "QUEUED", batch_id: batch.id })))
        .select("id");
      if (queueError || !queuedJobs || queuedJobs.length !== uniqueCandidates.length) {
        const { error: failBatchError } = await supabase
          .from("product_image_batch_runs")
          .update({ status: "FAILED", completed_at: new Date().toISOString() })
          .eq("id", batch.id);
        if (failBatchError) throw new Error("Product image jobs could not be queued and the batch could not be marked failed.");
        throw queueError ?? new Error("Not all selected products were added to the image queue.");
      }

      const { error: batchUpdateError } = await supabase
        .from("product_image_batch_runs")
        .update({ total_products: queuedJobs.length, processed_products: 0 })
        .eq("id", batch.id);
      if (batchUpdateError) throw batchUpdateError;
      const queued = queuedJobs.length;
      return NextResponse.json({ data: { batchId: batch.id, queued } }, { status: 201 });
    }

    if (parsed.data.action === "pause_batch") {
      await supabase.from("product_image_batch_runs").update({ status: "PAUSED" }).eq("id", parsed.data.batchId);
      await supabase.from("product_image_jobs").update({ status: "PAUSED" }).eq("batch_id", parsed.data.batchId).in("status", ["QUEUED", "DISCOVERING"]);
      return NextResponse.json({ data: { paused: true } });
    }

    if (parsed.data.action === "resume_batch") {
      await supabase.from("product_image_batch_runs").update({ status: "RUNNING" }).eq("id", parsed.data.batchId);
      await supabase.from("product_image_jobs").update({ status: "QUEUED" }).eq("batch_id", parsed.data.batchId).eq("status", "PAUSED");
      return NextResponse.json({ data: { resumed: true } });
    }

    if (parsed.data.action === "reject_job") {
      const { data: rejectedJob, error: rejectError } = await supabase
        .from("product_image_jobs")
        .update({
          status: "REJECTED",
          error_summary: parsed.data.reason ?? "Rejected by administrator.",
        })
        .eq("id", parsed.data.jobId)
        .eq("status", "PENDING_APPROVAL")
        .select("batch_id")
        .maybeSingle();
      if (rejectError) throw rejectError;
      if (!rejectedJob) return NextResponse.json({ error: "Only a candidate awaiting approval can be rejected." }, { status: 409 });

      let warning: string | undefined;
      if (rejectedJob.batch_id) {
        const { error: batchError } = await supabase.rpc("increment_product_image_batch_rejected" as never, { p_batch_id: rejectedJob.batch_id } as never);
        if (batchError) warning = "Candidate rejected, but batch progress could not be updated. Refresh the audit before relying on its counts.";
      }
      return NextResponse.json({ data: { rejected: true, ...(warning ? { warning } : {}) } });
    }

    const { data: job, error: jobError } = await supabase
      .from("product_image_jobs")
      .select("id,product_id,candidate_url,storage_path,alt_text,status,content_hash,source,source_url")
      .eq("id", parsed.data.jobId)
      .maybeSingle();
    if (jobError) throw jobError;
    if (!job || job.status !== "PENDING_APPROVAL" || (!job.candidate_url && !job.storage_path)) {
      return NextResponse.json({ error: "This job has no verified candidate image ready for approval." }, { status: 409 });
    }
    const imageUrl = job.candidate_url
      ?? supabase.storage.from("product-images").getPublicUrl(job.storage_path!).data.publicUrl;
    const [{ data: existingImage, error: existingImageError }, { data: existingPrimary, error: primaryError }] = await Promise.all([
      supabase.from("product_images").select("id").eq("product_id", job.product_id).eq("image_url", imageUrl).maybeSingle(),
      supabase.from("product_images").select("id").eq("product_id", job.product_id).eq("is_primary", true).maybeSingle(),
    ]);
    if (existingImageError) throw existingImageError;
    if (primaryError) throw primaryError;

    let insertedImageId: string | null = null;
    if (!existingImage) {
      let nextSortOrder = 0;
      if (existingPrimary) {
        const { data: existingRows, error: sortError } = await supabase
          .from("product_images")
          .select("sort_order")
          .eq("product_id", job.product_id)
          .order("sort_order", { ascending: false })
          .limit(1);
        if (sortError) throw sortError;
        nextSortOrder = (existingRows?.[0]?.sort_order ?? 0) + 1;
      }

      const { data: insertedImage, error: insertError } = await supabase.from("product_images").insert({
        product_id: job.product_id,
        image_url: imageUrl,
        alt_text: job.alt_text,
        sort_order: nextSortOrder,
        is_primary: !existingPrimary,
        created_at: new Date().toISOString(),
        approval_status: "approved",
        approved_at: new Date().toISOString(),
        approved_by: actorId,
        content_hash: job.content_hash,
        source: job.source,
        source_url: job.source_url,
      }).select("id").single();
      if (insertError || !insertedImage) throw insertError ?? new Error("Approved image could not be linked.");
      insertedImageId = insertedImage.id;
    }

    const approvedAt = new Date().toISOString();
    const { data: completedJob, error: completeError } = await supabase
      .from("product_image_jobs")
      .update({ status: "COMPLETED", approved_by: actorId, approved_at: approvedAt })
      .eq("id", job.id)
      .eq("status", "PENDING_APPROVAL")
      .select("id")
      .single();
    if (completeError || !completedJob) {
      if (insertedImageId) {
        const { error: rollbackError } = await supabase.from("product_images").delete().eq("id", insertedImageId);
        if (rollbackError) throw new Error("Image approval failed and its new image link could not be rolled back.");
      }
      throw completeError ?? new Error("Image approval job was already changed.");
    }

    const { data: approvedJob, error: approvedJobError } = await supabase
      .from("product_image_jobs")
      .select("batch_id")
      .eq("id", job.id)
      .maybeSingle();
    let warning = approvedJobError
      ? "Image approved, but batch progress could not be verified. Refresh the audit before relying on its counts."
      : undefined;
    if (!warning && approvedJob?.batch_id) {
      const { error: batchError } = await supabase.rpc("increment_product_image_batch_approved" as never, { p_batch_id: approvedJob.batch_id } as never);
      if (batchError) warning = "Image approved, but batch progress could not be updated. Refresh the audit before relying on its counts.";
    }
    return NextResponse.json({ data: { approved: true, ...(warning ? { warning } : {}) } });
  } catch {
    return NextResponse.json({ error: "The image studio action could not be completed." }, { status: 503 });
  }
}
