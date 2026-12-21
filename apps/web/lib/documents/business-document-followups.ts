import { z } from "zod";
import type { BusinessDocumentStatus } from "@dantown/database";

export const businessDocumentFollowUpStatuses = ["PENDING", "COMPLETED", "CANCELLED"] as const;

export const createBusinessDocumentFollowUpSchema = z.object({
  scheduledAt: z.string().datetime(),
  note: z.string().trim().min(1).max(500),
});

export const resolveBusinessDocumentFollowUpSchema = z.object({
  status: z.enum(["COMPLETED", "CANCELLED"]),
  note: z.string().trim().max(500).default(""),
});

export function canScheduleBusinessDocumentFollowUp(
  type: string,
  status: BusinessDocumentStatus,
) {
  return type === "QUOTATION" && !["CANCELLED", "REVERSED", "ARCHIVED"].includes(status);
}
