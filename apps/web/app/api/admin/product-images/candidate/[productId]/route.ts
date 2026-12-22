import { NextResponse } from "next/server";
import { z } from "zod";
import { getPermissionGuard } from "@/lib/auth/server";
import { STALE_PRODUCT_IMAGE_UPLOAD_MS } from "@/lib/product-images";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

const bucketName = "product-images";
const maxFileSize = 6 * 1024 * 1024;
const productIdSchema = z.string().uuid();

const imageTypes = {
  "image/jpeg": { extension: "jpg", signature: (bytes: Uint8Array) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
  "image/png": { extension: "png", signature: (bytes: Uint8Array) => String.fromCharCode(...bytes.slice(0, 8)) === "\x89PNG\r\n\x1a\n" },
  "image/webp": { extension: "webp", signature: (bytes: Uint8Array) => String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP" },
} as const;

async function ensureBucket(supabase: ReturnType<typeof createSupabaseServiceClient>) {
  const { data: buckets, error } = await supabase.storage.listBuckets();
  if (error) throw error;
  const bucket = buckets.find((item) => item.id === bucketName);
  if (bucket) {
    if (!bucket.public) throw new Error("Product image storage must remain public for storefront delivery.");
    return;
  }
  const { error: createError } = await supabase.storage.createBucket(bucketName, {
    public: true,
    fileSizeLimit: "6MB",
    allowedMimeTypes: Object.keys(imageTypes),
  });
  if (createError) throw createError;
}

export async function POST(request: Request, { params }: { params: Promise<{ productId: string }> }) {
  const guard = await getPermissionGuard("products.update");
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const { productId } = await params;
  if (!productIdSchema.safeParse(productId).success) return NextResponse.json({ error: "A valid product is required." }, { status: 400 });

  let fileBytes: Uint8Array;
  let fileMimeType: string;
  let sourceUrl: string | null = null;
  if (request.headers.get("content-type")?.includes("application/json")) {
    let body: unknown;
    try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid candidate URL request." }, { status: 400 }); }
    if (!body || typeof body !== "object" || !("sourceUrl" in body) || typeof body.sourceUrl !== "string") {
      return NextResponse.json({ error: "A candidate HTTPS image URL is required." }, { status: 400 });
    }
    sourceUrl = body.sourceUrl.trim();
    let candidateUrl: URL;
    try { candidateUrl = new URL(sourceUrl); } catch { return NextResponse.json({ error: "Use a valid HTTPS image URL." }, { status: 400 }); }
    if (candidateUrl.protocol !== "https:" || candidateUrl.hostname === "localhost" || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(candidateUrl.hostname)) {
      return NextResponse.json({ error: "Use a public HTTPS image URL." }, { status: 400 });
    }
    let upstream: Response;
    try {
      upstream = await fetch(candidateUrl, { redirect: "follow", signal: AbortSignal.timeout(10000), cache: "no-store" });
    } catch {
      return NextResponse.json({ error: "The candidate URL could not be reached." }, { status: 422 });
    }
    if (!upstream.ok) return NextResponse.json({ error: "The candidate URL returned an unavailable image." }, { status: 422 });
    fileMimeType = upstream.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
    if (!Object.prototype.hasOwnProperty.call(imageTypes, fileMimeType)) return NextResponse.json({ error: "The URL must return a JPG, PNG, or WEBP image." }, { status: 415 });
    const downloaded = new Uint8Array(await upstream.arrayBuffer());
    if (downloaded.byteLength === 0) return NextResponse.json({ error: "The candidate image is empty." }, { status: 415 });
    if (downloaded.byteLength > maxFileSize) return NextResponse.json({ error: "Choose an image smaller than 6 MB." }, { status: 413 });
    fileBytes = downloaded;
  } else {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Choose a candidate image." }, { status: 400 });
    if (file.size > maxFileSize) return NextResponse.json({ error: "Choose an image smaller than 6 MB." }, { status: 413 });
    fileMimeType = file.type;
    fileBytes = new Uint8Array(await file.arrayBuffer());
  }

  const imageType = Object.entries(imageTypes).find(([mimeType]) => mimeType === fileMimeType)?.[1];
  if (!imageType) return NextResponse.json({ error: "Use a JPG, PNG, or WEBP image." }, { status: 415 });
  if (!imageType.signature(fileBytes)) return NextResponse.json({ error: "The image content does not match its file type." }, { status: 415 });

  let activeJobId: string | null = null;
  let attemptCount = 1;
  let supabase: ReturnType<typeof createSupabaseServiceClient> | null = null;
  try {
    supabase = createSupabaseServiceClient({ fetchTimeoutMs: 15_000 });
    const [{ data: product, error: productError }, { data: existingImage }] = await Promise.all([
      supabase.from("products").select("id,name,sku,barcode,slug,manufacturer_part_number").eq("id", productId).maybeSingle(),
      supabase.from("product_images").select("id,image_url").eq("product_id", productId).eq("is_primary", true).maybeSingle(),
    ]);
    if (productError) throw productError;
    if (!product) return NextResponse.json({ error: "Product not found." }, { status: 404 });

    await ensureBucket(supabase);
    const digestInput = new Uint8Array(fileBytes).buffer;
    const hashBuffer = await crypto.subtle.digest("SHA-256", digestInput);
    const contentHash = [...new Uint8Array(hashBuffer)].map((value) => value.toString(16).padStart(2, "0")).join("");

    const { data: duplicateByProduct } = await supabase
      .from("product_image_jobs")
      .select("id")
      .eq("content_hash", contentHash)
      .in("status", ["QUEUED", "DISCOVERING", "PENDING_APPROVAL", "APPROVED", "UPLOADING"])
      .limit(1)
      .maybeSingle();
    if (duplicateByProduct) return NextResponse.json({ error: "This exact image candidate is already queued or approved in the image studio." }, { status: 409 });

    const { data: existingHash } = await supabase
      .from("product_images")
      .select("id")
      .eq("content_hash", contentHash)
      .limit(1)
      .maybeSingle();
    if (existingHash) return NextResponse.json({ error: "This exact image is already linked to an approved product." }, { status: 409 });

    const { data: job, error: jobLookupError } = await supabase
      .from("product_image_jobs")
      .select("id,status,attempted_count,updated_at")
      .eq("product_id", productId)
      .in("status", ["QUEUED", "DISCOVERING", "PAUSED", "FAILED", "UPLOADING"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (jobLookupError) throw jobLookupError;
    let jobStatus = job?.status;
    if (jobStatus === "UPLOADING") {
      const updatedAt = Date.parse(job.updated_at);
      if (!Number.isFinite(updatedAt) || Date.now() - updatedAt < STALE_PRODUCT_IMAGE_UPLOAD_MS) {
        return NextResponse.json({ error: "A candidate image upload is already in progress for this product." }, { status: 409 });
      }
      const staleBefore = new Date(Date.now() - STALE_PRODUCT_IMAGE_UPLOAD_MS).toISOString();
      const { data: reclaimedJob, error: reclaimError } = await supabase
        .from("product_image_jobs")
        .update({
          status: "FAILED",
          error_summary: "The previous upload was interrupted. Upload a candidate again to retry.",
        })
        .eq("id", job.id)
        .eq("status", "UPLOADING")
        .lt("updated_at", staleBefore)
        .select("id")
        .maybeSingle();
      if (reclaimError) throw reclaimError;
      if (!reclaimedJob) return NextResponse.json({ error: "This image job changed before its interrupted upload could be retried." }, { status: 409 });
      jobStatus = "FAILED";
    }

    let jobId = job?.id;
    attemptCount = (job?.attempted_count ?? 0) + 1;
    if (!jobId) {
      const { data: createdJob, error: createError } = await supabase
        .from("product_image_jobs")
        .insert({
          product_id: productId,
          status: "UPLOADING",
          alt_text: `Product photo of ${product.name}`,
          content_hash: contentHash,
          attempted_count: attemptCount,
        })
        .select("id")
        .single();
      if (createError || !createdJob) throw createError ?? new Error("Could not create image job.");
      jobId = createdJob.id;
    } else {
      const { data: startedJob, error: startError } = await supabase
        .from("product_image_jobs")
        .update({ status: "UPLOADING", attempted_count: attemptCount, error_summary: null })
        .eq("id", jobId)
        .eq("status", jobStatus)
        .select("id")
        .maybeSingle();
      if (startError) throw startError;
      if (!startedJob) return NextResponse.json({ error: "This image job changed before its retry could start." }, { status: 409 });
    }
    activeJobId = jobId;

    const storagePath = `product-image-candidates/${productId}/${jobId}-${crypto.randomUUID()}.${imageType.extension}`;
    const { error: uploadError } = await supabase.storage.from(bucketName).upload(storagePath, fileBytes, {
      contentType: fileMimeType,
      cacheControl: "300",
      upsert: false,
    });
    if (uploadError) throw uploadError;
    const candidateUrl = supabase.storage.from(bucketName).getPublicUrl(storagePath).data.publicUrl;

    const existingApprovedUrl = existingImage?.image_url?.trim();
    const duplicateImageUrl = existingApprovedUrl === candidateUrl;
    const { data: updatedJob, error: updateError } = await supabase
      .from("product_image_jobs")
      .update({
        status: duplicateImageUrl ? "REJECTED" : "PENDING_APPROVAL",
        source: sourceUrl ? "verified-url" : "administrator-upload",
        source_url: sourceUrl ?? candidateUrl,
        candidate_url: candidateUrl,
        thumbnail_url: candidateUrl,
        storage_path: storagePath,
        alt_text: `Product photo of ${product.name}`,
        match_confidence: 100,
        content_hash: contentHash,
        attempted_count: attemptCount,
        error_summary: duplicateImageUrl ? "This exact approved image is already linked to the product." : null,
      })
      .eq("id", jobId)
      .eq("status", "UPLOADING")
      .select("id")
      .maybeSingle();
    if (updateError) throw updateError;
    if (!updatedJob) throw new Error("The image job changed before its candidate could be saved.");

    return NextResponse.json({ data: { jobId, candidateUrl, duplicateImageUrl, status: duplicateImageUrl ? "REJECTED" : "PENDING_APPROVAL" } }, { status: 201 });
  } catch (error) {
    if (activeJobId && supabase) {
      try {
        const { error: failureUpdateError } = await supabase
          .from("product_image_jobs")
          .update({
            status: "FAILED",
            attempted_count: attemptCount,
            error_summary: "Candidate upload failed. Upload the image again to retry.",
          })
          .eq("id", activeJobId)
          .eq("status", "UPLOADING");
        if (failureUpdateError) console.error("Could not record the failed product image upload.");
      } catch {
        console.error("Could not record the failed product image upload.");
      }
    }
    console.error("Candidate image could not be uploaded:", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ error: "Candidate image could not be uploaded." }, { status: 503 });
  }
}
