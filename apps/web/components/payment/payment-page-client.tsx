"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Banknote,
  Check,
  CreditCard,
  LockKeyhole,
  MapPin,
  ShieldCheck,
  AlertCircle,
  Loader2,
} from "lucide-react";
import {
  clearPendingPaymentReminder,
  getPaymentAccessTokenFromLocation,
  readPendingPaymentReminder
} from "@/lib/pending-payment";
import { formatCurrency } from "@/lib/store-data";

type Props = {
  orderId: string;
  orderNumber: string;
  total: number;
  enabledProviders: Array<"PESAPAL" | "PAYSTACK">;
  cashAtPickupAvailable: boolean;
  cashUnavailableForDelivery: boolean;
};

export function PaymentPageClient({
  orderId,
  orderNumber,
  total,
  enabledProviders,
  cashAtPickupAvailable,
  cashUnavailableForDelivery,
}: Props) {
  const router = useRouter();
  const [paymentToken, setPaymentToken] = useState("");
  const [paymentTokenReady, setPaymentTokenReady] = useState(false);
  const [email, setEmail] = useState("");
  const [paymentError, setPaymentError] = useState("");
  const [startingPayment, setStartingPayment] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState<"PESAPAL" | "PAYSTACK" | "CASH">(
    enabledProviders.includes("PESAPAL")
      ? "PESAPAL"
      : enabledProviders.includes("PAYSTACK")
        ? "PAYSTACK"
        : cashAtPickupAvailable ? "CASH" : "PESAPAL",
  );
  const cashSelected = selectedMethod === "CASH";
  const onlineProviderAvailable = selectedMethod !== "CASH" && enabledProviders.includes(selectedMethod);

  useEffect(() => {
    if (!orderId) return;
    const pending = readPendingPaymentReminder();
    const fallbackToken = pending?.orderId === orderId ? pending.paymentToken : undefined;
    const frame = window.requestAnimationFrame(() => {
      const token = getPaymentAccessTokenFromLocation(window.location.hash, fallbackToken);
      setPaymentToken(token);
      setPaymentTokenReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [orderId]);

  useEffect(() => {
    clearPendingPaymentReminder();
  }, []);

  if (!orderId) {
    return (
      <main className="page-shell payment-page">
        <div className="payment-empty">
          <AlertCircle size={42} />

          <h1>Payment session not found</h1>

          <p>
            Your payment session could not be found. Return to your cart
            and start checkout again.
          </p>

          <Link
            href="/cart"
            className="button button-primary"
          >
            Return to cart
          </Link>
        </div>
      </main>
    );
  }

  if (!paymentTokenReady) {
    return (
      <main className="page-shell payment-page">
        <div className="payment-empty">
          <Loader2 className="animate-spin" size={32} />
          <h1>Preparing secure payment</h1>
        </div>
      </main>
    );
  }

  if (!paymentToken) {
    return (
      <main className="page-shell payment-page">
        <div className="payment-empty">
          <AlertCircle size={42} />
          <h1>Payment session not found</h1>
          <p>Return to your cart and start checkout again.</p>
          <Link href="/cart" className="button button-primary">Return to cart</Link>
        </div>
      </main>
    );
  }

  const startProviderCheckout = async () => {
    if (selectedMethod === "CASH") return;
    setStartingPayment(true);
    setPaymentError("");
    try {
      const response = await fetch(`/api/checkout/${selectedMethod.toLowerCase()}-init`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, email, paymentToken })
      });
      const result: unknown = await response.json();
      if (
        !response.ok ||
        typeof result !== "object" ||
        result === null ||
        !("redirectUrl" in result) ||
        typeof result.redirectUrl !== "string"
      ) {
        const message =
          typeof result === "object" &&
          result !== null &&
          "error" in result &&
          typeof result.error === "string"
            ? result.error
            : `Unable to start ${selectedMethod} checkout.`;
        throw new Error(message);
      }
      window.sessionStorage.setItem(`dantown-payment-token:${orderId}`, paymentToken);
      window.location.assign(result.redirectUrl);
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : `Unable to start ${selectedMethod} checkout.`);
      setStartingPayment(false);
    }
  };

  const startCashCheckout = async () => {
    setStartingPayment(true);
    setPaymentError("");
    try {
      const response = await fetch("/api/checkout/cash", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, paymentToken }),
      });
      const result: { error?: string } = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Unable to place this cash-at-pickup order.");
      }
      router.push(`/order-confirmation?orderId=${encodeURIComponent(orderId)}`);
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : "Unable to place this cash-at-pickup order.");
      setStartingPayment(false);
    }
  };

  const selectedProviderName = selectedMethod === "PESAPAL" ? "Pesapal" : selectedMethod === "PAYSTACK" ? "Paystack" : "";

  return (
    <main className="page-shell payment-page">
      {/* TOP BAR */}
      <div className="payment-topbar">
        <Link
          href="/checkout"
          className="payment-back"
        >
          <ArrowLeft size={18} />
          <span>Back to checkout</span>
        </Link>

        <div className="payment-security">
          <LockKeyhole size={16} />
          <span>Secure checkout</span>
        </div>
      </div>

      {/* PROGRESS */}
      <div
        className="checkout-progress"
        aria-label="Checkout progress"
      >
        <div className="checkout-step complete">
          <span>
            <Check size={15} />
          </span>
          <strong>Cart</strong>
        </div>

        <div className="checkout-line complete" />

        <div className="checkout-step complete">
          <span>
            <Check size={15} />
          </span>
          <strong>Details</strong>
        </div>

        <div className="checkout-line active" />

        <div className="checkout-step active">
          <span>3</span>
          <strong>Payment</strong>
        </div>
      </div>

      <div className="payment-layout">
        {/* MAIN PAYMENT CARD */}
        <section className="payment-main">
          <div className="payment-heading">
            <span className="payment-eyebrow">
              ORDER {orderNumber}
            </span>

            <h1>Choose how to pay</h1>

            <p>Online payments are confirmed by the provider. Cash-at-pickup orders stay unpaid until Dantown verifies the cash.</p>
          </div>

          {/* PAYMENT METHODS */}
          <div className="payment-section">
            <div className="section-heading">
              <div>
                <span className="section-number">01</span>
                <div>
                  <h2>Payment method</h2>
                  <p>Select a payment method available for this order.</p>
                </div>
              </div>
            </div>

            <div className="payment-methods">
              {enabledProviders.map((provider) => (
                <button
                  className={`payment-method${selectedMethod === provider ? " selected" : ""}`}
                  type="button"
                  key={provider}
                  aria-pressed={selectedMethod === provider}
                  onClick={() => setSelectedMethod(provider)}
                >
                  <div className="method-icon"><CreditCard size={22} /></div>
                  <div className="method-content">
                    <div className="method-title">
                      <strong>{provider === "PESAPAL" ? "Pesapal" : "Paystack"}</strong>
                      {selectedMethod === provider && <span className="recommended">Secure checkout</span>}
                    </div>
                    <p>{provider === "PESAPAL"
                      ? "Pay using the payment methods securely enabled in Pesapal checkout."
                      : "Continue to Paystack’s secure checkout to complete your payment."}</p>
                  </div>
                  <div className="method-radio">{selectedMethod === provider && <Check size={15} />}</div>
                </button>
              ))}
              {cashAtPickupAvailable && (
                <button
                  className={`payment-method${cashSelected ? " selected" : ""}`}
                  type="button"
                  aria-pressed={cashSelected}
                  onClick={() => setSelectedMethod("CASH")}
                >
                  <div className="method-icon"><Banknote size={22} /></div>
                  <div className="method-content">
                    <div className="method-title">
                      <strong>Cash at pickup</strong>
                      {cashSelected && <span className="recommended">Test option</span>}
                    </div>
                    <p>Pay in cash when collecting your order. It will remain unpaid until Dantown verifies collection.</p>
                  </div>
                  <div className="method-radio">{cashSelected && <Check size={15} />}</div>
                </button>
              )}
              {cashUnavailableForDelivery && (
                <div className="payment-help">
                  <AlertCircle size={16} />
                  <span>Cash is currently available for pickup orders only. Choose pickup to pay cash; delivery orders require an enabled online payment provider.</span>
                </div>
              )}
              {enabledProviders.length === 0 && !cashAtPickupAvailable && (
                <div className="payment-help">
                  <AlertCircle size={16} />
                  <span>No online payment method is configured. Contact Dantown support to complete this order.</span>
                </div>
              )}
            </div>
          </div>

          {!cashSelected && onlineProviderAvailable && (
            <div className="payment-section payment-input-section">
              <div className="section-heading">
                <div>
                  <span className="section-number">02</span>
                  <div>
                    <h2>Email for payment</h2>
                    <p>The selected provider uses this address for the secure payment session.</p>
                  </div>
                </div>
              </div>
              <label className="form-field">
                <span>Email address</span>
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </label>
            </div>
          )}

          {/* ACTION */}
          <div className="payment-action">
            <button
              type="button"
              className="button button-primary payment-button"
              onClick={cashSelected ? startCashCheckout : startProviderCheckout}
              disabled={startingPayment || !paymentToken || (cashSelected ? !cashAtPickupAvailable : !onlineProviderAvailable || !email.trim())}
            >
              {startingPayment ? <Loader2 className="animate-spin" size={18} /> : null}
              <span>{startingPayment ? "Preparing order…" : cashSelected ? "Place cash-at-pickup order" : onlineProviderAvailable ? `Continue to ${selectedProviderName}` : "Payment unavailable"}</span>
            </button>
            {paymentError && <p className="payment-error" role="alert">{paymentError}</p>}

            <Link
              className="button button-secondary payment-button"
              href={`/order-confirmation?orderId=${encodeURIComponent(orderId)}`}
            >
              View order status
            </Link>

            <p className="payment-protection">
              <LockKeyhole size={15} />
              Your payment information is protected.
            </p>
          </div>
        </section>

        {/* ORDER SUMMARY */}
        <aside className="payment-summary">
          <div className="summary-header">
            <span>YOUR ORDER</span>

            <strong>{orderNumber}</strong>
          </div>

          <div className="summary-total">
            <span>Total to pay</span>

            <strong>
              {formatCurrency(total)}
            </strong>

            <small>KES</small>
          </div>

          <div className="summary-divider" />

          <div className="summary-row">
            <span>Payment</span>

            <strong>{cashSelected ? "Cash at pickup" : selectedProviderName}</strong>
          </div>

          <div className="summary-row">
            <span>Order</span>

            <strong>{orderNumber}</strong>
          </div>

          <div className="summary-divider" />

          <div className="summary-security">
            <ShieldCheck size={20} />

            <div>
              <strong>Shop with confidence</strong>

              <p>
                Genuine electrical and solar products
                backed by Dantown support.
              </p>
            </div>
          </div>

          <div className="summary-location">
            <MapPin size={18} />

            <div>
              <strong>Dantown Electrical</strong>

              <span>
                Kitale, Kenya
              </span>
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}