export const ORDER_EDIT_WINDOW_MINUTES = 4 * 60;
export const ORDER_EDIT_WINDOW_MS = ORDER_EDIT_WINDOW_MINUTES * 60 * 1000;

const CANCELLABLE_ORDER_STATUSES = new Set(["PENDING", "PAYMENT_PENDING", "FAILED"]);

export function isOrderCancellableStatus(status: string | null | undefined): boolean {
  return Boolean(status && CANCELLABLE_ORDER_STATUSES.has(status.toUpperCase()));
}

export function getOrderEditWindow(createdAt: string | Date | null | undefined): Date | null {
  if (!createdAt) return null;

  const created = createdAt instanceof Date ? createdAt : new Date(createdAt);
  if (Number.isNaN(created.getTime())) return null;

  return new Date(created.getTime() + ORDER_EDIT_WINDOW_MS);
}

export function isOrderModifiable(status: string | null | undefined, createdAt: string | Date | null | undefined): boolean {
  if (!createdAt) return false;
  if (!isOrderCancellableStatus(status)) return false;

  const expiresAt = getOrderEditWindow(createdAt);
  if (!expiresAt) return false;

  return Date.now() <= expiresAt.getTime();
}

export function getOrderEditExpiryLabel(createdAt: string | Date | null | undefined): string | null {
  const expiresAt = getOrderEditWindow(createdAt);
  if (!expiresAt) return null;
  return expiresAt.toLocaleString("en-KE", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  });
}
