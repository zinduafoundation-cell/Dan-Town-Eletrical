import { describe, expect, it } from "vitest";
import { getOrderEditWindow, isOrderCancellableStatus, isOrderModifiable, ORDER_EDIT_WINDOW_MS } from "./order-edit-window";

describe("order edit window", () => {
  it("keeps pending orders modifiable for four hours", () => {
    const now = Date.now();
    const createdAt = new Date(now - 3 * 60 * 60 * 1000).toISOString();

    expect(isOrderModifiable("PENDING", createdAt)).toBe(true);
    expect(isOrderModifiable("PAYMENT_PENDING", createdAt)).toBe(true);
    expect(isOrderCancellableStatus("FAILED")).toBe(true);
    expect(ORDER_EDIT_WINDOW_MS).toBe(4 * 60 * 60 * 1000);
    expect(getOrderEditWindow(createdAt)?.getTime()).toBe(now + 60 * 60 * 1000);
  });

  it("locks the order after four hours or when it is no longer actionable", () => {
    const createdAt = new Date(Date.now() - 4 * 60 * 60 * 1000 - 1).toISOString();

    expect(isOrderModifiable("PENDING", createdAt)).toBe(false);
    expect(isOrderModifiable("DELIVERED", createdAt)).toBe(false);
    expect(isOrderModifiable("PAID", new Date().toISOString())).toBe(false);
    expect(isOrderModifiable("PROCESSING", new Date().toISOString())).toBe(false);
    expect(isOrderModifiable("CANCELLED", new Date().toISOString())).toBe(false);
    expect(isOrderCancellableStatus("PAID")).toBe(false);
  });
});
