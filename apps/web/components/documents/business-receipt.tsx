import Image from "next/image";
import type { CSSProperties } from "react";
import type { BusinessDocumentType } from "@dantown/database";
import type { BusinessDocumentSettings } from "@/lib/documents/business-document-settings";
import { isVerifiedBusinessPaymentReceipt } from "@/lib/documents/business-receipt";

export type BusinessReceiptLine = { name: string; sku?: string | null; quantity: number; total: number };

export function BusinessReceipt({
  settings,
  variant = "OTHER",
  title = "Receipt",
  reference,
  date,
  customer,
  customerContact,
  paymentMethod,
  paymentTerms,
  dueDate,
  documentStatus,
  notes,
  taxPin,
  relatedReference,
  preparedBy,
  checkedBy,
  approvedBy,
  termsAndConditions,
  showTotals = true,
  lines,
  subtotal,
  discount,
  tax,
  delivery,
  total,
}: {
  settings: BusinessDocumentSettings;
  variant?: BusinessDocumentType;
  title?: string;
  reference: string;
  date: string;
  customer?: string | null;
  customerContact?: string | null;
  paymentMethod?: string | null;
  paymentTerms?: string | null;
  dueDate?: string | null;
  documentStatus?: string | null;
  notes?: string | null;
  taxPin?: string | null;
  relatedReference?: string | null;
  preparedBy?: string | null;
  checkedBy?: string | null;
  approvedBy?: string | null;
  termsAndConditions?: string | null;
  showTotals?: boolean;
  lines: BusinessReceiptLine[];
  subtotal?: number;
  discount?: number;
  tax?: number;
  delivery?: number;
  total: number;
}) {
  const currency = (amount: number) => `KSh ${amount.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const verifiedReceipt = isVerifiedBusinessPaymentReceipt(variant, relatedReference);
  const documentClass = variant.toLowerCase().replaceAll("_", "-");
  return (
    <article className={`business-receipt business-receipt--${documentClass}`} data-document-type={variant} data-paper-size={settings.paperSize} style={{ "--document-accent": settings.accentColor } as CSSProperties}>
      <header className="business-receipt-header">
        <div className="business-receipt-brand">
          {settings.logoUrl
            ? <Image src={settings.logoUrl} alt="" width={72} height={72} unoptimized />
            : <span className="business-receipt-brand-mark">{settings.businessName.trim().slice(0, 1).toUpperCase()}</span>}
          <div className="business-receipt-identity">
            <h2>{settings.businessName}</h2>
            {settings.branchName && <p>{settings.branchName}</p>}
            <p>{settings.address}{settings.country !== "Kenya" ? `, ${settings.country}` : ""}</p>
            {settings.phone && <p>{settings.phone}</p>}
            {settings.email && <p>{settings.email}</p>}
            {settings.registrationNumber && <p>Reg. No: {settings.registrationNumber}</p>}
            {settings.kraPin && <p>KRA PIN: {settings.kraPin}</p>}
          </div>
        </div>
        <div className="business-receipt-document-heading">
          {verifiedReceipt && <strong className="business-receipt-verified">Payment received · verified</strong>}
          {documentStatus === "REVERSED" && <strong className="business-receipt-reversed">Reversed · not a live financial document</strong>}
          <span>Business document</span>
          <h1>{title}</h1>
        </div>
      </header>

      <section className="business-receipt-parties" aria-label="Document parties and details">
        {settings.showCustomer && (customer || customerContact || taxPin) ? <div className="business-receipt-party">
          <span>Bill to</span>
          <strong>{customer || "Customer / supplier"}</strong>
          {customerContact && <p>{customerContact}</p>}
          {taxPin && <p>PIN: {taxPin}</p>}
        </div> : <div className="business-receipt-party">
          <span>Prepared for</span>
          <strong>{settings.businessName}</strong>
        </div>}
        <dl className="business-receipt-meta">
          <div><dt>Document no.</dt><dd>{reference}</dd></div>
          <div><dt>Date</dt><dd>{date}</dd></div>
          {dueDate && <div><dt>Due date</dt><dd>{dueDate}</dd></div>}
          {relatedReference && <div><dt>Related reference</dt><dd>{relatedReference}</dd></div>}
          {documentStatus && <div><dt>Status</dt><dd>{documentStatus.replaceAll("_", " ")}</dd></div>}
          {paymentTerms && <div><dt>Payment terms</dt><dd>{paymentTerms}</dd></div>}
        </dl>
      </section>

      <div className="business-receipt-lines">
        <table>
          <thead><tr><th>Description</th><th className="business-receipt-qty">Qty</th><th className="business-receipt-unit">Unit</th><th className="business-receipt-amount">Amount</th></tr></thead>
          <tbody>{lines.map((line, index) => (
            <tr key={`${line.name}-${index}`}>
              <td>{line.name}{settings.showItemSkus && line.sku && <small>SKU {line.sku}</small>}</td>
              <td className="business-receipt-qty">{line.quantity}</td>
              <td className="business-receipt-unit">{currency(line.quantity ? line.total / line.quantity : line.total)}</td>
              <td className="business-receipt-amount">{currency(line.total)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {showTotals && <div className="business-receipt-totals">
        {subtotal !== undefined && <p><span>Subtotal</span><strong>{currency(subtotal)}</strong></p>}
        {discount !== undefined && discount > 0 && <p><span>Discount</span><strong>-{currency(discount)}</strong></p>}
        {settings.showTax && tax !== undefined && <p><span>VAT / Tax</span><strong>{currency(tax)}</strong></p>}
        {delivery !== undefined && <p><span>Delivery</span><strong>{currency(delivery)}</strong></p>}
        {settings.showPaymentMethod && paymentMethod && <p><span>Payment</span><strong>{paymentMethod}</strong></p>}
        <p className="business-receipt-total"><span>Total</span><strong>{currency(total)}</strong></p>
      </div>}
      {notes && <p className="business-receipt-notes"><strong>Notes:</strong> {notes}</p>}
      {termsAndConditions && <p className="business-receipt-notes"><strong>Terms and conditions:</strong> {termsAndConditions}</p>}
      {(preparedBy || checkedBy || approvedBy) && <div className="business-document-signatures">
        {preparedBy && <p><span>Prepared by</span><strong>{preparedBy}</strong></p>}
        {checkedBy && <p><span>Checked by</span><strong>{checkedBy}</strong></p>}
        {approvedBy && <p><span>Approved by</span><strong>{approvedBy}</strong></p>}
      </div>}
      {variant === "QUOTATION" && <div className="business-document-acceptance">
        <strong>Customer acceptance</strong>
        <p>Accepted by: <span /></p>
        <p>Signature: <span /></p>
        <p>Date: <span /></p>
      </div>}
      <footer className="business-receipt-footer">{settings.footer}</footer>
    </article>
  );
}
