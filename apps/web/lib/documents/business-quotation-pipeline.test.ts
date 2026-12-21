import { describe, expect, it } from "vitest";
import { getActiveBusinessQuotationValue, getBusinessQuotationStatusCount } from "./business-quotation-pipeline";
import type { BusinessQuotationPipelineTotal } from "./business-quotation-pipeline";

const rows: BusinessQuotationPipelineTotal[] = [
  { document_status: "DRAFT", quotation_count: 2, quotation_total: 1250.25 },
  { document_status: "SENT", quotation_count: 1, quotation_total: 500.1 },
  { document_status: "CONFIRMED", quotation_count: 1, quotation_total: 100 },
  { document_status: "CANCELLED", quotation_count: 1, quotation_total: 700 },
  { document_status: "ARCHIVED", quotation_count: 1, quotation_total: 200 },
];

describe("business quotation pipeline summaries", () => {
  it("counts the requested stored status and returns zero for empty statuses", () => {
    expect(getBusinessQuotationStatusCount(rows, "SENT")).toBe(1);
    expect(getBusinessQuotationStatusCount(rows, "APPROVED")).toBe(0);
  });

  it("totals active quotation value in cents and excludes cancelled and archived quotes", () => {
    expect(getActiveBusinessQuotationValue(rows)).toBe(1850.35);
    expect(getActiveBusinessQuotationValue([])).toBe(0);
  });
});
