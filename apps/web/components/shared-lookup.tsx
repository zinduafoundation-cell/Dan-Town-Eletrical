"use client";
/* eslint-disable @next/next/no-img-element -- Lookup images are administrator-supplied URLs. */

import { useEffect, useRef, useState } from "react";
import { Plus, Search } from "lucide-react";

export type SharedLookupKind = "customer" | "product" | "supplier" | "document";
export type SharedLookupItem = {
  id: string;
  title: string;
  subtitle: string;
  detail?: string | null;
  price?: number;
  stock?: number;
  sku?: string | null;
  barcode?: string | null;
  imageUrl?: string | null;
  reference?: string;
  phone?: string | null;
  email?: string | null;
};

type Props = {
  kind: SharedLookupKind;
  label: string;
  value?: string;
  placeholder?: string;
  onChange?: (value: string) => void;
  onSelect: (item: SharedLookupItem) => void;
  onAddNew?: () => void;
};

export function SharedLookup({ kind, label, value, placeholder, onChange, onSelect, onAddNew }: Props) {
  const [query, setQuery] = useState(value ?? "");
  const [items, setItems] = useState<SharedLookupItem[]>([]);
  const storageKey = `dantown.lookup.recent.${kind}`;
  const [recent, setRecent] = useState<SharedLookupItem[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) ?? "[]") as SharedLookupItem[];
      return stored.filter((item) => item?.id && item?.title).slice(0, 5);
    } catch {
      return [];
    }
  });
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: MouseEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", closeOutside);
    return () => document.removeEventListener("mousedown", closeOutside);
  }, [open]);

  useEffect(() => {
    const search = (value ?? query).trim();
    if (search.length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetch(`/api/centre/lookup?kind=${kind}&q=${encodeURIComponent(search)}`, { signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Lookup failed.");
        setItems(result.data ?? []);
        setError("");
      } catch (caught) {
        if (caught instanceof Error && caught.name === "AbortError") return;
        setItems([]);
        setError(caught instanceof Error ? caught.message : "Lookup failed.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [kind, query, value]);

  function choose(item: SharedLookupItem) {
    setQuery(item.title);
    onChange?.(item.title);
    onSelect(item);
    setOpen(false);
    try {
      const next = [item, ...recent.filter((entry) => entry.id !== item.id)].slice(0, 5);
      localStorage.setItem(storageKey, JSON.stringify(next));
      setRecent(next);
    } catch {
      // Recent choices are optional; selection and search remain usable.
    }
  }

  const displayed = (value ?? query).trim().length >= 2 ? items : recent;

  return (
    <div className="shared-lookup" ref={boxRef}>
      <label>
        {label}
        <div className="shared-lookup-control">
          <Search size={18} aria-hidden="true" />
          <input
            value={value !== undefined ? value : query}
            placeholder={placeholder ?? `Search ${kind}s`}
            aria-label={label}
            onFocus={() => setOpen(true)}
            onChange={(event) => {
              setQuery(event.target.value);
              onChange?.(event.target.value);
              setOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") setOpen(false);
              if (event.key === "Enter" && displayed[0]) {
                event.preventDefault();
                choose(displayed[0]);
              }
              if (event.key === "ArrowDown" && displayed.length) {
                event.preventDefault();
                boxRef.current?.querySelector<HTMLButtonElement>(".shared-lookup-result")?.focus();
              }
            }}
          />
        </div>
      </label>
      {open && (
        <div className="shared-lookup-menu" role="listbox" aria-label={`${kind} choices`}>
          {query.trim().length < 2 && recent.length > 0 && <p className="shared-lookup-heading">Recent choices</p>}
          {loading && <p role="status">Searching...</p>}
          {!loading && error && <p role="alert">{error}</p>}
          {!loading && !error && query.trim().length >= 2 && displayed.length === 0 && <p>No matches found.</p>}
          {displayed.map((item) => (
            <button type="button" role="option" aria-selected="false" className="shared-lookup-result" key={item.id} onClick={() => choose(item)}>
              {item.imageUrl && <img src={item.imageUrl} alt="" />}
              <span><strong>{item.title}</strong><small>{item.subtitle}</small></span>
              {item.detail && <b>{item.detail}</b>}
            </button>
          ))}
          {onAddNew && (
            <button type="button" className="shared-lookup-add" onClick={onAddNew}>
              <Plus size={16} /> Add new {kind}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
