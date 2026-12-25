export type ReceiptEmailContent = {
  receiptNumber: string;
  orderNumber: string;
  date: string;
  customerName: string;
  currency: string;
  paymentMethod: string;
  items: Array<{ name: string; sku: string | null; quantity: number; total: number }>;
  subtotal: number;
  discount: number;
  tax: number;
  delivery: number;
  total: number;
  amountPaid: number;
  balanceDue: number;
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function formatAmount(value: number, currency: string) {
  return `${escapeHtml(currency)} ${value.toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function buildReceiptEmailHtml(receipt: ReceiptEmailContent) {
  const itemRows = receipt.items.map((item) => `
    <tr>
      <td style="padding:10px 8px;border-bottom:1px solid #e5eaf0">
        ${escapeHtml(String(item.quantity))} × ${escapeHtml(item.name)}
        ${item.sku ? `<small style="display:block;color:#718096">${escapeHtml(item.sku)}</small>` : ""}
      </td>
      <td style="padding:10px 8px;border-bottom:1px solid #e5eaf0;text-align:right;white-space:nowrap">
        ${formatAmount(item.total, receipt.currency)}
      </td>
    </tr>`).join("");
  const totals = [
    ["Subtotal", receipt.subtotal],
    ["Discount", -receipt.discount],
    ["VAT", receipt.tax],
    ["Delivery", receipt.delivery],
    ["Total", receipt.total],
    ["Paid", receipt.amountPaid],
    ["Balance due", receipt.balanceDue],
  ].filter(([label, value]) => label !== "Discount" || Number(value) !== 0)
    .filter(([label, value]) => label !== "Balance due" || Number(value) !== 0)
    .map(([label, value]) => `
      <tr>
        <td style="padding:6px 8px;color:#475a73">${label}</td>
        <td style="padding:6px 8px;text-align:right;font-weight:700">${formatAmount(Number(value), receipt.currency)}</td>
      </tr>`).join("");

  return `<!doctype html><html><body style="margin:0;background:#f3f6fa;font-family:Arial,sans-serif;color:#182638">
    <main style="max-width:640px;margin:24px auto;padding:24px;background:#fff;border:1px solid #e3e9f0;border-radius:16px">
      <p style="margin:0;color:#f07836;font-size:12px;font-weight:700;letter-spacing:2px">DANTOWN ELECTRICAL</p>
      <h1 style="margin:8px 0 18px;color:#071a32;font-size:24px">Payment receipt</h1>
      <p style="margin:4px 0"><strong>Receipt:</strong> ${escapeHtml(receipt.receiptNumber)}</p>
      <p style="margin:4px 0"><strong>Order:</strong> ${escapeHtml(receipt.orderNumber)}</p>
      <p style="margin:4px 0"><strong>Date:</strong> ${escapeHtml(new Date(receipt.date).toLocaleString("en-KE"))}</p>
      <p style="margin:4px 0"><strong>Customer:</strong> ${escapeHtml(receipt.customerName)}</p>
      <p style="margin:4px 0 18px"><strong>Payment:</strong> ${escapeHtml(receipt.paymentMethod)}</p>
      <table role="presentation" style="width:100%;border-collapse:collapse">
        <thead><tr style="background:#f3f6fa;text-align:left"><th style="padding:10px 8px">Item</th><th style="padding:10px 8px;text-align:right">Amount</th></tr></thead>
        <tbody>${itemRows}</tbody>
        <tfoot>${totals}</tfoot>
      </table>
      <p style="margin:20px 0 0;color:#718096;font-size:12px">Thank you for shopping with Dantown Electrical.</p>
    </main>
  </body></html>`;
}
