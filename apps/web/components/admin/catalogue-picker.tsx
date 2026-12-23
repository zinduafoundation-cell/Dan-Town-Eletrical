/* eslint-disable @next/next/no-img-element -- Catalogue images are administrator-supplied URLs. */
"use client";

import { useEffect, useState } from "react";

export type CatalogueItem = { id: string; name: string; price: number; image: string | null };
type Props = {
  counts: Record<string, number>;
  total: number;
  onPick: (item: CatalogueItem) => void;
  onClose: () => void;
};

type CatalogueResponse = { data: CatalogueItem[]; pages: number; error?: string };

export function CataloguePicker({ counts, total, onPick, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [responseState, setResponseState] = useState<{
    key: string;
    items: CatalogueItem[];
    pages: number;
    status: string;
  } | null>(null);
  const requestKey = `${page}\u0000${query}`;
  const currentResponse = responseState?.key === requestKey ? responseState : null;

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/admin/business-documents/catalogue?page=${page}&q=${encodeURIComponent(query)}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = await response.json() as CatalogueResponse;
        if (!response.ok) throw new Error(result.error ?? "The catalogue could not be loaded.");
        if (controller.signal.aborted) return;
        setResponseState({
          key: requestKey,
          items: result.data,
          pages: result.pages,
          status: result.data.length ? "" : "No products found.",
        });
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === "AbortError") return;
        if (controller.signal.aborted) return;
        setResponseState({
          key: requestKey,
          items: [],
          pages: 1,
          status: error instanceof Error ? error.message : "The catalogue could not be loaded.",
        });
      });
    return () => controller.abort();
  }, [page, query, requestKey]);

  const items = currentResponse?.items ?? [];
  const pages = currentResponse?.pages ?? 1;
  const status = currentResponse?.status ?? "Loading...";

  return (
    <div role="dialog" aria-modal="true" aria-label="Product catalogue" className="dk-picker">
      <input
        autoFocus
        aria-label="Search products"
        placeholder="Search products"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setPage(1);
        }}
      />
      <p role="status">{status}</p>
      <div className="dk-grid">
        {items.map((item) => (
          <button type="button" key={item.id} className="dk-card" onClick={() => onPick(item)}>
            {item.image && <img src={item.image} alt="" loading="lazy" />}
            <span>{item.name}</span>
            <b>KSh {item.price.toLocaleString("en-KE")}</b>
            {counts[item.id] ? <em>Added x {counts[item.id]}</em> : null}
          </button>
        ))}
      </div>
      <div className="dk-picker-bar">
        <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page} of {pages}</span>
        <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        <button type="button" className="dk-primary" onClick={onClose}>
          Done · KSh {total.toLocaleString("en-KE")}
        </button>
      </div>
    </div>
  );
}
