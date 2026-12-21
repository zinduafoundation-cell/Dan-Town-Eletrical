"use client";

import { useMemo, useState } from "react";
import { Clock3, XCircle } from "lucide-react";
import { getOrderEditExpiryLabel, isOrderCancellableStatus, isOrderModifiable } from "@/lib/order-edit-window";

export function OrderManagementActions({
  orderId,
  orderStatus,
  createdAt,
  isAdmin = false,
  onUpdated,
}: {
  orderId: string;
  orderStatus: string | null;
  createdAt: string | null;
  isAdmin?: boolean;
  onUpdated?: () => void;
}) {
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canModify = useMemo(() => isOrderModifiable(orderStatus, createdAt), [orderStatus, createdAt]);
  const canCancel = useMemo(
    () => isOrderCancellableStatus(orderStatus) && (canModify || isAdmin),
    [canModify, isAdmin, orderStatus]
  );
  const expiryLabel = useMemo(() => getOrderEditExpiryLabel(createdAt), [createdAt]);

  async function cancelOrder() {
    try {
      setIsLoading(true);
      setError(null);
      setMessage(null);

      const response = await fetch(`/api/orders/${orderId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Customer requested cancellation" }),
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(payload?.error || "Unable to cancel this order.");
      }

      setMessage("Order cancelled. Your order history is retained.");
      onUpdated?.();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Something went wrong.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="order-management-actions">
      <div className="order-management-meta">
        {canModify ? (
          <span className="order-edit-window"><Clock3 size={14} /> Cancellation available until {expiryLabel}</span>
        ) : isOrderCancellableStatus(orderStatus) ? (
          <span className="order-edit-window locked">Cancellation window expired</span>
        ) : (
          <span className="order-edit-window locked">Cancellation not available for this order status</span>
        )}
      </div>

      {message && <p className="order-action-message success">{message}</p>}
      {error && <p className="order-action-message error">{error}</p>}

      {canCancel && (
        <div className="order-action-buttons">
          <button
            type="button"
            className="button secondary"
            onClick={cancelOrder}
            disabled={isLoading}
          >
            <XCircle size={15} /> {isLoading ? "Cancelling..." : "Cancel order"}
          </button>
        </div>
      )}
    </div>
  );
}
