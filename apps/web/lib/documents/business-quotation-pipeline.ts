import type { BusinessDocumentStatus } from "./business-document-types";

export type BusinessQuotationPipelineTotal = {
  document_status: BusinessDocumentStatus;
  quotation_count: number;
  quotation_total: number;
};

const excludedFromActiveValue = new Set<BusinessDocumentStatus>(["CANCELLED", "REVERSED", "ARCHIVED"]);

export function getActiveBusinessQuotationValue(rows: BusinessQuotationPipelineTotal[]) {
  const cents = rows.reduce((total, row) => {
    if (excludedFromActiveValue.has(row.document_status)) return total;
    return total + Math.round(Number(row.quotation_total) * 100);
  }, 0);
  return cents / 100;
}

export function getBusinessQuotationStatusCount(rows: BusinessQuotationPipelineTotal[], status: BusinessDocumentStatus) {
  return rows.find((row) => row.document_status === status)?.quotation_count ?? 0;
}
