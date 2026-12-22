"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

const types = [
  { value: "QUOTATION", label: "Quotation", party: "CUSTOMER", who: "Customer" },
  { value: "PROFORMA_INVOICE", label: "Proforma invoice", party: "CUSTOMER", who: "Customer" },
  { value: "INVOICE", label: "Invoice", party: "CUSTOMER", who: "Customer", ref: "Sales order number" },
  { value: "PURCHASE_ORDER", label: "Purchase order", party: "SUPPLIER", who: "Supplier", ref: "Purchase order number (from Purchases)" },
  { value: "DELIVERY_NOTE", label: "Delivery note", party: "CUSTOMER", who: "Customer", ref: "Sales order number" },
] as const;
const blank = { name: "", quantity: "1", unitPrice: "" };
const field = { width: "100%", padding: 12, border: "1px solid #94a3b8", borderRadius: 8, font: "inherit", background: "transparent", color: "inherit" } as const;
const button = { ...field, cursor: "pointer", fontWeight: 600 } as const;

function nairobiDate() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function QuickDocumentForm() {
  const [type, setType] = useState<(typeof types)[number]>(types[0]);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [reference, setReference] = useState("");
  const [lines, setLines] = useState([blank]);
  const [vat, setVat] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const subtotal = Math.round(lines.reduce((sum, line) => sum + Number(line.quantity) * Number(line.unitPrice), 0) * 100) / 100;
  const tax = vat ? Math.round(subtotal * 16) / 100 : 0;
  const update = (index: number, key: keyof typeof blank, value: string) =>
    setLines(lines.map((line, lineIndex) => (lineIndex === index ? { ...line, [key]: value } : line)));

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/business-documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentType: type.value,
          counterpartyType: type.party,
          customerName: name,
          customerContact: contact || null,
          relatedReference: "ref" in type ? reference.trim() : null,
          issueDate: nairobiDate(),
          tax,
          lineItems: lines.map((line) => ({
            name: line.name,
            quantity: Number(line.quantity),
            unitPrice: Number(line.unitPrice),
          })),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(`${type.label} saved. Open Business documents to print it.`);
      setName("");
      setContact("");
      setReference("");
      setLines([blank]);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Not saved. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} style={{ display: "grid", gap: 12, maxWidth: 640 }}>
      <div style={{ display: "flex", gap: 8 }}>
        {types.map((item) => (
          <button
            key={item.value}
            type="button"
            aria-pressed={item === type}
            onClick={() => {
              setType(item);
              setReference("");
            }}
            style={{ ...button, ...(item === type ? { background: "#15803d", color: "#fff" } : {}) }}
          >
            {item.label}
          </button>
        ))}
      </div>
      {"ref" in type && (
        <label>
          {type.ref}
          <input required maxLength={160} style={field} value={reference} onChange={(event) => setReference(event.target.value)} />
        </label>
      )}
      <label>
        {type.who} name
        <input required maxLength={160} style={field} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label>
        Phone or email
        <input maxLength={120} style={field} value={contact} onChange={(event) => setContact(event.target.value)} />
      </label>
      {lines.map((line, index) => (
        <fieldset key={index} style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 8, border: 0, padding: 0 }}>
          <input
            required
            aria-label="Item"
            placeholder="Item"
            maxLength={160}
            style={{ ...field, gridColumn: "1 / -1" }}
            value={line.name}
            onChange={(event) => update(index, "name", event.target.value)}
          />
          <input
            required
            aria-label="Quantity"
            type="number"
            min="0.01"
            step="any"
            style={field}
            value={line.quantity}
            onChange={(event) => update(index, "quantity", event.target.value)}
          />
          <input
            required
            aria-label="Unit price"
            placeholder="Unit price (KSh)"
            type="number"
            min="0"
            step="any"
            style={field}
            value={line.unitPrice}
            onChange={(event) => update(index, "unitPrice", event.target.value)}
          />
          {lines.length > 1 && (
            <button type="button" style={{ ...button, gridColumn: "1 / -1" }} onClick={() => setLines(lines.filter((_, lineIndex) => lineIndex !== index))}>
              Remove item
            </button>
          )}
        </fieldset>
      ))}
      <button type="button" style={button} disabled={lines.length >= 100} onClick={() => setLines([...lines, blank])}>
        Add item
      </button>
      <label><input type="checkbox" checked={vat} onChange={(event) => setVat(event.target.checked)} /> Add 16% VAT</label>
      <strong>Total: KSh {(subtotal + tax).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
      <button disabled={busy} style={{ ...button, background: "#15803d", color: "#fff" }}>
        {busy ? "Saving..." : `Save ${type.label.toLowerCase()}`}
      </button>
      <p role="status">{message}</p>
      <p>Invoices and delivery notes require a sales order number; purchase orders require an existing purchase order.</p>
      <Link href="/admin/documents">Business documents (print, delivery notes, receipts)</Link>
    </form>
  );
}
