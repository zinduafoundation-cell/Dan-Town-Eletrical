import { describe, expect, it } from "vitest";
import {
  canScheduleBusinessDocumentFollowUp,
  createBusinessDocumentFollowUpSchema,
  resolveBusinessDocumentFollowUpSchema,
} from "./business-document-followups";

describe("business document follow-ups", () => {
  it("accepts a scheduled note and trims its text", () => {
    expect(createBusinessDocumentFollowUpSchema.parse({
      scheduledAt: "2026-12-22T09:00:00.000Z",
      note: "  Check quotation response  ",
    }).note).toBe("Check quotation response");
  });

  it("rejects malformed dates and empty notes", () => {
    expect(createBusinessDocumentFollowUpSchema.safeParse({ scheduledAt: "tomorrow", note: "Call" }).success).toBe(false);
    expect(createBusinessDocumentFollowUpSchema.safeParse({ scheduledAt: "2026-12-22T09:00:00.000Z", note: "  " }).success).toBe(false);
  });

  it("only allows resolving a follow-up as completed or cancelled", () => {
    expect(resolveBusinessDocumentFollowUpSchema.safeParse({ status: "COMPLETED" }).success).toBe(true);
    expect(resolveBusinessDocumentFollowUpSchema.safeParse({ status: "PENDING" }).success).toBe(false);
  });

  it("allows follow-ups only for active business quotations", () => {
    expect(canScheduleBusinessDocumentFollowUp("QUOTATION", "SENT")).toBe(true);
    expect(canScheduleBusinessDocumentFollowUp("INVOICE", "SENT")).toBe(false);
    expect(canScheduleBusinessDocumentFollowUp("QUOTATION", "ARCHIVED")).toBe(false);
  });
});
