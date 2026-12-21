"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { buildQuoteStatusSummary } from "@/lib/quote-status";

type QuotationItem = {
  id: string;
  product_name_snapshot: string;
  sku_snapshot: string;
  quantity: number;
  unit_price: number;
  line_total: number;
};

type CustomerQuotation = {
  id: string;
  quote_number: string;
  total: number;
  subtotal: number;
  discount: number;
  vat: number;
  delivery_fee: number;
  status: string;
  valid_until: string | null;
  terms: string | null;
  items: QuotationItem[];
  canRespond: boolean;
};

const currency = new Intl.NumberFormat("en-KE", { style: "currency", currency: "KES" });

export function CustomerQuotationCard({ quote }: { quote: CustomerQuotation }) {
  const [status, setStatus] = useState(quote.status);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const summary = buildQuoteStatusSummary({
    status,
    total: quote.total,
    valid_until: quote.valid_until,
  });
  const canRespond = quote.canRespond && (status === "SENT" || status === "VIEWED");

  async function respond(response: "ACCEPTED" | "REJECTED") {
    const prompt = response === "ACCEPTED"
      ? "Accept this quotation? This records your approval only; it does not place an order or start a payment."
      : "Reject this quotation? This records your response for the Dantown team.";
    if (!window.confirm(prompt)) return;

    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await fetch(`/api/account/quotes/${encodeURIComponent(quote.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ response }),
      });
      const payload = await result.json() as { response?: string; message?: string; error?: string };
      if (!result.ok || !payload.response) {
        throw new Error(payload.error ?? "Unable to record your response.");
      }
      setStatus(payload.response);
      setMessage(payload.message ?? "Your response was recorded.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to record your response.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="account-address-card customer-quotation-card">
      <header>
        <strong>{quote.quote_number || "Quote request"}</strong>
        <span>{summary.label}</span>
      </header>
      <div className="customer-quotation-meta">
        <span>{summary.validity}</span>
        <strong>{summary.amount}</strong>
      </div>
      {quote.items.length > 0 ? (
        <details className="customer-quotation-details">
          <summary>Review quotation details ({quote.items.length} items)</summary>
          <div className="customer-quotation-items">
            {quote.items.map((item) => (
              <div className="customer-quotation-item" key={item.id}>
                <span>{item.product_name_snapshot}<small>{item.sku_snapshot} · Qty {item.quantity}</small></span>
                <strong>{currency.format(item.line_total)}</strong>
              </div>
            ))}
          </div>
          <dl className="customer-quotation-totals">
            <div><dt>Subtotal</dt><dd>{currency.format(quote.subtotal)}</dd></div>
            {quote.discount > 0 && <div><dt>Discount</dt><dd>−{currency.format(quote.discount)}</dd></div>}
            {quote.vat > 0 && <div><dt>VAT</dt><dd>{currency.format(quote.vat)}</dd></div>}
            {quote.delivery_fee > 0 && <div><dt>Delivery</dt><dd>{currency.format(quote.delivery_fee)}</dd></div>}
            <div><dt>Total</dt><dd>{currency.format(quote.total)}</dd></div>
          </dl>
          {quote.terms && <p className="customer-quotation-terms"><strong>Terms:</strong> {quote.terms}</p>}
        </details>
      ) : (
        <span>Quotation details are not available yet.</span>
      )}
      {canRespond && quote.items.length > 0 && (
        <div className="customer-quotation-actions">
          <button type="button" className="button button-primary" disabled={busy} onClick={() => void respond("ACCEPTED")}>
            {busy ? "Saving..." : "Accept quotation"}
          </button>
          <button type="button" className="button button-secondary" disabled={busy} onClick={() => void respond("REJECTED")}>
            Reject
          </button>
        </div>
      )}
      {canRespond && quote.items.length === 0 && (
        <span>Contact Dantown for the quotation details before responding.</span>
      )}
      {message && <p className="customer-quotation-feedback" role="status">{message}</p>}
      {error && <p className="customer-quotation-error" role="alert">{error}</p>}
      <Link className="text-link" href="/request-quote">Request a new quote <ArrowRight size={15} /></Link>
    </article>
  );
}
