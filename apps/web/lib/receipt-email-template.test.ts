import { describe, expect, it } from "vitest";
import { buildReceiptEmailHtml, type ReceiptEmailContent } from "./receipt-email-template";

const receipt: ReceiptEmailContent = {
  receiptNumber: "RCPT-1",
  orderNumber: "DT-1",
  date: "2026-12-25T12:00:00.000Z",
  customerName: "<Customer>",
  currency: "KES",
  paymentMethod: "M-Pesa",
  items: [{ name: "<Lamp>", sku: "SKU-1", quantity: 2, total: 1200 }],
  subtotal: 1000,
  discount: 0,
  tax: 200,
  delivery: 0,
  total: 1200,
  amountPaid: 1200,
  balanceDue: 0,
};

describe("buildReceiptEmailHtml", () => {
  it("renders receipt details and escapes customer and catalogue text", () => {
    const html = buildReceiptEmailHtml(receipt);

    expect(html).toContain("RCPT-1");
    expect(html).toContain("DT-1");
    expect(html).toContain("2 × &lt;Lamp&gt;");
    expect(html).toContain("&lt;Customer&gt;");
    expect(html).not.toContain("<Lamp>");
  });

  it("shows a remaining balance for a deposit receipt", () => {
    const html = buildReceiptEmailHtml({ ...receipt, amountPaid: 400, balanceDue: 800 });

    expect(html).toContain("Balance due");
    expect(html).toContain("800.00");
  });
});
