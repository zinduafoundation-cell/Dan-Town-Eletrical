import type { BusinessDocumentType } from "@dantown/database";

const paymentReferencePattern = /^PAYMENT:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isVerifiedBusinessPaymentReceipt(
  documentType: BusinessDocumentType,
  relatedReference: string | null | undefined,
) {
  return documentType === "RECEIPT"
    && relatedReference !== null
    && relatedReference !== undefined
    && paymentReferencePattern.test(relatedReference);
}
