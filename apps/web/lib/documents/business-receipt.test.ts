import { describe, expect, it } from "vitest";
import { isVerifiedBusinessPaymentReceipt } from "./business-receipt";

describe("verified business payment receipt indicator", () => {
  it("recognizes receipt records linked to a payment UUID", () => {
    expect(isVerifiedBusinessPaymentReceipt("RECEIPT", "PAYMENT:6c33b0e1-e425-4e1b-97fd-b9787cbcb4da")).toBe(true);
  });

  it("does not display payment verification on other documents or arbitrary references", () => {
    expect(isVerifiedBusinessPaymentReceipt("INVOICE", "PAYMENT:6c33b0e1-e425-4e1b-97fd-b9787cbcb4da")).toBe(false);
    expect(isVerifiedBusinessPaymentReceipt("RECEIPT", "PAYMENT:not-a-uuid")).toBe(false);
    expect(isVerifiedBusinessPaymentReceipt("RECEIPT", null)).toBe(false);
  });
});
