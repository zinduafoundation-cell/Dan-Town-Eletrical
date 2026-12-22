"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { Check, ImagePlus, Images, Pause, Play, RefreshCw, Search, Upload, X } from "lucide-react";

type AuditProduct = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  slug: string;
  manufacturerPartNumber: string | null;
  imageCount: number;
  status: "no_images" | "one_image" | "multiple_images";
  duplicateUrlCount: number;
  primaryImage: string | null;
};

type ImageJob = {
  id: string;
  product_id: string;
  status: string;
  candidate_url: string | null;
  thumbnail_url: string | null;
  alt_text: string | null;
  match_confidence: number | null;
  attempted_count: number;
  error_summary: string | null;
  updated_at: string;
  isUploadStale: boolean;
};

type BatchRun = {
  id: string;
  scope: "missing" | "one_image" | "all_products";
  status: string;
  batch_size: number;
  total_products: number;
  processed_products: number;
  approved_products: number;
  rejected_products: number;
  failed_products: number;
  updated_at: string;
};

type AuditData = {
  totals: { noImages: number; oneImage: number; multipleImages: number; duplicateUrls: number };
  products: AuditProduct[];
  jobs: ImageJob[];
  batches: BatchRun[];
};

export function BulkProductImageStudio() {
  const [data, setData] = useState<AuditData | null>(null);
  const [filter, setFilter] = useState<"no_images" | "one_image" | "multiple_images" | "all">("no_images");
  const [query, setQuery] = useState("");
  const [productPage, setProductPage] = useState(1);
  const [scopeLimit, setScopeLimit] = useState(25);
  const [busy, setBusy] = useState(false);
  const [uploadingProductId, setUploadingProductId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [brokenCheck, setBrokenCheck] = useState<{ checked: number; broken: Array<{ id: string; productId: string; imageUrl: string }>; nextCursor: string | null } | null>(null);
  const [candidateUrls, setCandidateUrls] = useState<Record<string, string>>({});

  async function load() {
    const response = await fetch("/api/admin/product-images", { cache: "no-store" });
    const result = await response.json() as { data?: AuditData; error?: string };
    if (!response.ok || !result.data) throw new Error(result.error ?? "Unable to load image audit.");
    setData(result.data);
  }

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      void load().catch((error) => {
        if (active) setMessage(error instanceof Error ? error.message : "Unable to load image audit.");
      });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  async function action(payload: Record<string, unknown>) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/product-images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json() as { data?: { warning?: string }; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Image studio action failed.");
      setMessage(result.data?.warning ?? "Image studio updated.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Image studio action failed.");
    } finally {
      setBusy(false);
    }
  }

  const products = (data?.products ?? []).filter((product) => {
    const matchesFilter = filter === "all" || product.status === filter;
    const term = query.trim().toLowerCase();
    const matchesSearch = !term || [product.name, product.sku, product.barcode, product.slug, product.manufacturerPartNumber]
      .some((value) => value?.toLowerCase().includes(term));
    return matchesFilter && matchesSearch;
  });
  const pageSize = 50;
  const pageCount = Math.max(1, Math.ceil(products.length / pageSize));
  const currentPage = Math.min(productPage, pageCount);
  const visibleProducts = products.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  async function uploadCandidate(productId: string, file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setUploadingProductId(productId);
    setMessage("");
    try {
      const form = new FormData();
      form.set("file", file);
      const response = await fetch(`/api/admin/product-images/candidate/${productId}`, { method: "POST", body: form });
      const result = await response.json() as { data?: unknown; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Candidate upload failed.");
      setMessage("Candidate uploaded and waiting for administrator approval.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Candidate upload failed.");
    } finally {
      setUploadingProductId(null);
      setBusy(false);
    }
  }

  async function addCandidateUrl(productId: string) {
    const sourceUrl = candidateUrls[productId]?.trim();
    if (!sourceUrl) {
      setMessage("Enter an HTTPS candidate image URL.");
      return;
    }
    setBusy(true);
    setUploadingProductId(productId);
    setMessage("");
    try {
      const response = await fetch(`/api/admin/product-images/candidate/${productId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceUrl }),
      });
      const result = await response.json() as { data?: unknown; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Candidate URL could not be verified.");
      setCandidateUrls((current) => ({ ...current, [productId]: "" }));
      setMessage("Candidate URL verified and waiting for administrator approval.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Candidate URL could not be verified.");
    } finally {
      setUploadingProductId(null);
      setBusy(false);
    }
  }

  async function checkBroken() {
    setBusy(true);
    setMessage("");
    let cursor: string | null = null;
    let hasMore = true;
    let checked = 0;
    let broken: Array<{ id: string; productId: string; imageUrl: string }> = [];
    try {
      while (hasMore) {
        const response = await fetch("/api/admin/product-images", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "check_broken", limit: 50, ...(cursor ? { cursor } : {}) }),
        });
        const result = await response.json() as {
          data?: { checked: number; broken: Array<{ id: string; productId: string; imageUrl: string }>; nextCursor: string | null };
          error?: string;
        };
        if (!response.ok || !result.data) throw new Error(result.error ?? "Broken URL check failed.");
        checked += result.data.checked;
        broken = [...broken, ...result.data.broken];
        cursor = result.data.nextCursor;
        hasMore = cursor !== null;
        setBrokenCheck({ checked, broken, nextCursor: cursor });
        setMessage(`Checking image URLs: ${checked} checked, ${broken.length} broken or inaccessible.`);
      }
      setMessage(`Checked all ${checked} image URLs; ${broken.length} broken or inaccessible.`);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Broken URL check failed.";
      setMessage(checked > 0 ? `${reason} Partial scan: ${checked} checked, ${broken.length} broken or inaccessible.` : reason);
    } finally {
      setBusy(false);
    }
  }

  const activeBatch = data?.batches.find((batch) => batch.status === "RUNNING" || batch.status === "PAUSED") ?? null;

  return (
    <section className="image-studio">
      <header className="image-studio-header">
        <div>
          <p className="eyebrow">Approved product media</p>
          <h2>Bulk Product Image Studio</h2>
          <p>Audit, queue, compare, approve, and publish product images without overwriting existing approved media.</p>
        </div>
        <button type="button" className="button button-secondary" onClick={() => void load()} disabled={busy}><RefreshCw size={15} /> Refresh audit</button>
      </header>

      {message && <p className="image-studio-message" role="status">{message}</p>}

      <div className="image-studio-metrics">
        <article><span><ImagePlus size={18} /></span><div><small>Missing</small><strong>{data?.totals.noImages.toLocaleString() ?? "—"}</strong></div></article>
        <article><span><Images size={18} /></span><div><small>One image</small><strong>{data?.totals.oneImage.toLocaleString() ?? "—"}</strong></div></article>
        <article><span><Upload size={18} /></span><div><small>Two or more</small><strong>{data?.totals.multipleImages.toLocaleString() ?? "—"}</strong></div></article>
        <article><span><X size={18} /></span><div><small>Duplicate URLs</small><strong>{data?.totals.duplicateUrls.toLocaleString() ?? "—"}</strong></div></article>
      </div>
      <button type="button" className="button button-secondary" disabled={busy} onClick={() => void checkBroken()}>
        <RefreshCw size={15} /> Check all image URLs
      </button>
      {brokenCheck && <p className="image-studio-message" role="status">
        URL check: {brokenCheck.checked} checked, {brokenCheck.broken.length} inaccessible{brokenCheck.nextCursor !== null ? " (partial scan)" : ""}.
      </p>}

      <section className="image-studio-batch">
        <div>
          <p className="eyebrow">Controlled batch</p>
          <h3>{activeBatch ? `${activeBatch.status} batch · ${activeBatch.processed_products}/${activeBatch.total_products}` : "No active batch"}</h3>
          {activeBatch && <div className="image-studio-progress"><span style={{ width: `${activeBatch.total_products ? Math.min(100, (activeBatch.processed_products / activeBatch.total_products) * 100) : 0}%` }} /></div>}
        </div>
        <label>Batch size<select value={scopeLimit} onChange={(event) => setScopeLimit(Number(event.target.value))}><option value={25}>25 products</option><option value={50}>50 products</option><option value={100}>100 products</option></select></label>
        <div className="image-studio-batch-actions">
          <button type="button" className="button button-primary" disabled={busy} onClick={() => void action({ action: "enqueue", scope: "missing", limit: scopeLimit })}><Upload size={15} /> Queue missing</button>
          <button type="button" className="button button-secondary" disabled={busy} onClick={() => void action({ action: "enqueue", scope: "one_image", limit: scopeLimit })}><Images size={15} /> Queue second images</button>
          {activeBatch?.status === "RUNNING" && <button type="button" className="button button-secondary" disabled={busy} onClick={() => void action({ action: "pause_batch", batchId: activeBatch.id })}><Pause size={15} /> Pause</button>}
          {activeBatch?.status === "PAUSED" && <button type="button" className="button button-secondary" disabled={busy} onClick={() => void action({ action: "resume_batch", batchId: activeBatch.id })}><Play size={15} /> Resume</button>}
        </div>
      </section>

      <section className="image-studio-toolbar">
        <label><Search size={16} /><span className="sr-only">Search products</span><input value={query} onChange={(event) => { setQuery(event.target.value); setProductPage(1); }} placeholder="Name, SKU, barcode or model" /></label>
        <div role="tablist" aria-label="Image audit filters">
          {([["no_images", "No image"], ["one_image", "One image"], ["multiple_images", "Two+"], ["all", "All"]] as const).map(([id, label]) => <button type="button" role="tab" aria-selected={filter === id} className={filter === id ? "is-active" : undefined} key={id} onClick={() => { setFilter(id); setProductPage(1); }}>{label}</button>)}
        </div>
      </section>

      <nav className="image-studio-pagination" aria-label="Product image audit pages">
        <p>Showing {products.length ? (currentPage - 1) * pageSize + 1 : 0}–{Math.min(currentPage * pageSize, products.length)} of {products.length.toLocaleString()} products</p>
        <div>
          <button type="button" className="button button-secondary" disabled={currentPage <= 1} onClick={() => setProductPage((page) => Math.max(1, page - 1))}>Previous</button>
          <span>Page {currentPage} of {pageCount}</span>
          <button type="button" className="button button-secondary" disabled={currentPage >= pageCount} onClick={() => setProductPage((page) => Math.min(pageCount, page + 1))}>Next</button>
        </div>
      </nav>

      <div className="image-studio-grid">
        {visibleProducts.map((product) => (
          <article className="image-studio-card" key={product.id}>
            <div className="image-studio-preview">{product.primaryImage ? <Image src={product.primaryImage} alt={`${product.name} current product image`} fill sizes="(max-width: 560px) 100vw, 220px" unoptimized /> : <div><ImagePlus size={28} /><span>Missing image</span></div>}</div>
            <div className="image-studio-card-copy">
              <p className="eyebrow">{product.sku}</p>
              <h3>{product.name}</h3>
              <small>{product.manufacturerPartNumber ? `Model ${product.manufacturerPartNumber}` : product.slug}</small>
              <div className="image-studio-card-status"><span>{product.imageCount} image{product.imageCount === 1 ? "" : "s"}</span>{product.duplicateUrlCount > 0 && <strong>Duplicate URL</strong>}</div>
              <label className="image-studio-upload"><Upload size={15} />{uploadingProductId === product.id ? "Uploading…" : "Upload verified candidate"}<input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void uploadCandidate(product.id, file); }} /></label>
              <div className="image-studio-url-candidate">
                <input
                  aria-label={`Candidate HTTPS image URL for ${product.name}`}
                  disabled={busy}
                  value={candidateUrls[product.id] ?? ""}
                  onChange={(event) => setCandidateUrls((current) => ({ ...current, [product.id]: event.target.value }))}
                  placeholder="Official HTTPS candidate URL"
                />
                <button type="button" className="button button-secondary" disabled={busy} onClick={() => void addCandidateUrl(product.id)}>Verify URL</button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {visibleProducts.length === 0 && (
        <div className="empty-state">
          <h3>No products match this view.</h3>
          <p>Try a different image status or search term.</p>
        </div>
      )}

      {data?.jobs.length ? <section className="image-studio-jobs">
        <div className="section-heading"><div><p className="eyebrow">Approval queue</p><h2>Candidate review</h2></div><strong>{data.jobs.length} recent jobs</strong></div>
        <div className="image-studio-job-list">
          {data.jobs.map((job) => {
            const interruptedUpload = job.status === "UPLOADING" && job.isUploadStale;
            const canUploadCandidate = job.status === "QUEUED" || job.status === "FAILED" || interruptedUpload;
            return <article key={job.id} className="image-studio-job">
              <div className="image-studio-job-preview">{job.candidate_url || job.thumbnail_url ? <Image src={job.candidate_url ?? job.thumbnail_url ?? ""} alt="Candidate product image" fill sizes="64px" unoptimized /> : <div><ImagePlus size={24} /></div>}</div>
              <div><p className="eyebrow">{job.status}</p><strong>{job.match_confidence ? `${job.match_confidence}% match confidence` : "Awaiting verified match"}</strong><small>{job.error_summary ?? "No upload or verification issue recorded."}</small></div>
              {job.status === "PENDING_APPROVAL" && <div className="image-studio-job-actions"><button type="button" className="button button-primary" disabled={busy} onClick={() => void action({ action: "approve_job", jobId: job.id })}><Check size={15} /> Approve</button><button type="button" className="button button-secondary" disabled={busy} onClick={() => void action({ action: "reject_job", jobId: job.id })}><X size={15} /> Reject</button></div>}
              {canUploadCandidate && (
                <div className="image-studio-job-retry">
                  <small>{interruptedUpload ? "This upload appears interrupted. Select the candidate again to safely retry." : job.status === "FAILED" ? "Upload failed. Select a replacement candidate to retry." : "Add a verified candidate image to this queued job."}</small>
                  <label className="image-studio-upload">
                    {job.status === "QUEUED" ? <Upload size={15} /> : <RefreshCw size={15} />}
                    {uploadingProductId === job.product_id ? "Uploading…" : interruptedUpload || job.status === "FAILED" ? "Retry upload" : "Upload candidate"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                      disabled={busy}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        void uploadCandidate(job.product_id, file);
                      }}
                    />
                  </label>
                </div>
              )}
            </article>;
          })}
        </div>
      </section> : null}
    </section>
  );
}
