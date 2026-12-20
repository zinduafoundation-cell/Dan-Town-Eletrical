import { NextResponse } from "next/server";
import { z } from "zod";
import { getPermissionGuard } from "@/lib/auth/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Choose a candidate image." }, { status: 400 });
  if (file.size > maxFileSize) return NextResponse.json({ error: "Choose an image smaller than 6 MB." }, { status: 413 });

  const imageType = Object.entries(imageTypes).find(([mimeType]) => mimeType === file.type)?.[1];
  if (!imageType) return NextResponse.json({ error: "Use a JPG, PNG, or WEBP image." }, { status: 415 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!imageType.signature(bytes)) return NextResponse.json({ error: "The image content does not match its file type." }, { status: 415 });

  try {
    const supabase = createSupabaseServiceClient();
    const [{ data: product, error: productError }, { data: existingImage }] = await Promise.all([
      supabase.from("products").select("id,name,sku,barcode,slug,manufacturer_part_number").eq("id", productId).maybeSingle(),
      supabase.from("product_images").select("id,image_url").eq("product_id", productId).eq("is_primary", true).maybeSingle(),
    ]);
    if (productError) throw productError;
    if (!product) return NextResponse.json({ error: "Product not found." }, { status: 404 });

    await ensureBucket(supabase);
    const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);
    const contentHash = [...new Uint8Array(hashBuffer)].map((value) => value.toString(16).padStart(2, "0")).join("");

    const { data: duplicateByProduct } = await supabase
      .from("product_image_jobs")
      .select("id")
      .eq("product_id", productId)
      .eq("content_hash", contentHash)
      .in("status", ["QUEUED", "DISCOVERING", "PENDING_APPROVAL", "APPROVED", "UPLOADING"])
      .limit(1)
      .maybeSingle();
    if (duplicateByProduct) return NextResponse.json({ error: "This exact image candidate is already queued or approved for this product." }, { status: 409 });

    const { data: job, error: jobLookupError } = await supabase
      .from("product_image_jobs")
      .select("id")
      .eq("product_id", productId)
      .in("status", ["QUEUED", "DISCOVERING", "PAUSED"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (jobLookupError) throw jobLookupError;

    let jobId = job?.id;
    if (!jobId) {
      const { data: createdJob, error: createError } = await supabase
        .from("product_image_jobs")
        .insert({ product_id: productId, status: "UPLOADING", alt_text: `Product photo of ${product.name}`, content_hash: contentHash })
        .select("id")
        .single();
      if (createError || !createdJob) throw createError ?? new Error("Could not create image job.");
      jobId = createdJob.id;
    }

    const storagePath = `product-image-candidates/${productId}/${jobId}.${imageType.extension}`;
    const { error: uploadError } = await supabase.storage.from(bucketName).upload(storagePath, bytes, {
      contentType: file.type,
      cacheControl: "300",
      upsert: false,
    });
    if (uploadError) throw uploadError;
    const candidateUrl = supabase.storage.from(bucketName).getPublicUrl(storagePath).data.publicUrl;

    const existingApprovedUrl = existingImage?.image_url?.trim();
    const duplicateImageUrl = existingApprovedUrl === candidateUrl;
    const { error: updateError } = await supabase
      .from("product_image_jobs")
      .update({
        status: duplicateImageUrl ? "REJECTED" : "PENDING_APPROVAL",
        source: "administrator-upload",
        source_url: candidateUrl,
        candidate_url: candidateUrl,
        thumbnail_url: candidateUrl,
        storage_path: storagePath,
        alt_text: `Product photo of ${product.name}`,
        match_confidence: 100,
        content_hash: contentHash,
        attempted_count: 1,
        error_summary: duplicateImageUrl ? "This exact approved image is already linked to the product." : null,
      })
      .eq("id", jobId);
    if (updateError) throw updateError;

    return NextResponse.json({ data: { jobId, candidateUrl, duplicateImageUrl, status: duplicateImageUrl ? "REJECTED" : "PENDING_APPROVAL" } }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Candidate image could not be uploaded." }, { status: 503 });
  }
}
