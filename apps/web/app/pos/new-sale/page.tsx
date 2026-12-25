/* eslint-disable @next/next/no-img-element -- Product images are administrator-supplied remote URLs. */
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Banknote, CreditCard, FileText, Minus, Pause, Play, Plus, Search, ShoppingCart, Sparkles, Trash2 } from "lucide-react";
import { z } from "zod";
import { APP_CURRENCY } from "@dantown/shared";
import { CameraBarcodeScanner } from "@/components/pos/camera-barcode-scanner";
import { CashSessionPanel } from "@/components/pos/cash-session";
import { enqueueSale, getQueuedProductQuantities } from "@/lib/pos/offline-queue";
import { matchesPOSProduct } from "@/lib/pos/product-search";
import { getCentreOfflineAccess, getOfflinePOSProducts, type OfflinePOSProduct } from "@/lib/centre/offline-storage";
import { createHeldSale, getHeldSales, removeHeldSale, upsertHeldSale, type HeldSale } from "@/lib/pos/held-sales";
import { showPOSReceiptEffect } from "@/lib/pos/receipt-effect";
import { boughtTogether, money, parseSmartLine, topPicks } from "@/lib/pos/smart";
import { SharedLookup } from "@/components/shared-lookup";
import { useRouter } from "next/navigation";

type Product = OfflinePOSProduct;
type PriceApprovalStatus = "PENDING" | "APPROVED" | "REJECTED";
type PriceApprovalView = {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  minimumPrice: number;
  requestedPrice: number;
  reason: string;
  status: PriceApprovalStatus;
  requestedByName: string;
  requestedByCurrentUser: boolean;
  createdAt: string;
};
type CartItem = Product & {
  cartQty: number;
  unitPrice: number;
  discount: number;
  approvalId: string | null;
  approvalRequestId: string | null;
  approvalStatus: PriceApprovalStatus | null;
};
type Customer = { id: string; name: string; phone: string | null; email: string | null };

const posReceiptSchema = z.object({
  receiptNumber: z.string(),
  subtotal: z.number(),
  discount: z.number(),
  tax: z.number(),
  delivery: z.number(),
  total: z.number(),
  amountPaid: z.number().optional(),
  balanceDue: z.number().optional(),
  paymentMethod: z.string(),
  date: z.string(),
  items: z.array(z.object({
    name: z.string(),
    sku: z.string().nullable(),
    qty: z.number(),
    total: z.number(),
  })).min(1),
});
const receiptEmailResponseSchema = z.object({
  status: z.enum(["sent", "skipped", "failed"]),
  reason: z.string().optional(),
});
const cashCheckoutResponseSchema = z.object({
  success: z.literal(true),
  change: z.number().finite(),
  receipt: posReceiptSchema,
  receiptEmail: receiptEmailResponseSchema.optional(),
});
const manualCheckoutResponseSchema = z.object({
  success: z.literal(true),
  creditSale: z.boolean().optional(),
  balance: z.number().optional(),
  dueDate: z.string().nullable().optional(),
  receipt: posReceiptSchema.optional(),
  receiptEmail: receiptEmailResponseSchema.optional(),
});

function receiptEmailNotice(result: z.infer<typeof receiptEmailResponseSchema> | undefined) {
  if (!result || result.status === "sent") return result?.status === "sent" ? " Receipt emailed." : "";
  if (result.status === "failed") return " Sale completed, but the receipt email could not be sent.";
  if (result.reason === "email_provider_not_configured") return " Receipt email is not configured.";
  if (result.reason === "customer_email_unavailable") return " No customer email is saved; the receipt was not emailed.";
  if (result.reason === "transactional_email_disabled") return " Customer email preferences disable transactional receipts.";
  return "";
}

async function fetchProducts(search: string, limit = 100): Promise<Product[]> {
  const getCachedProducts = async () => {
    const catalogue = await getOfflinePOSProducts();
    if (!catalogue?.complete) throw new Error("No complete product catalogue is saved for offline POS. Connect and download it first.");
    const queuedQuantities = await getQueuedProductQuantities();
    return catalogue.products
      .map((product) => ({ ...product, qty: Math.max(0, product.qty - (queuedQuantities[product.id] ?? 0)) }))
      .filter((product) => matchesPOSProduct(product, search))
      .slice(0, search ? limit : catalogue.products.length);
  };

  if (!navigator.onLine) return getCachedProducts();
  try {
    const response = await fetch(`/api/pos/products?limit=${limit}${search ? `&search=${encodeURIComponent(search)}` : ""}`);
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error ?? "Failed to load products.");
    return result.data as Product[];
  } catch (error) {
    if (navigator.onLine) throw error;
    return getCachedProducts();
  }
}

export default function NewSalePage() {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(true);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [stockFilter, setStockFilter] = useState<"all" | "in" | "low">("all");
  const [customerName, setCustomerName] = useState("Walk-in Customer");
  const [customerSearch, setCustomerSearch] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [tenderMethod, setTenderMethod] = useState<"CASH" | "MPESA_PAYBILL" | "MPESA_TILL" | "MPESA_PHONE" | "CARD" | "BANK" | "CREDIT" | "DEPOSIT" | "SPLIT">("CASH");
  const [paymentReference, setPaymentReference] = useState("");
  const [creditDueDate, setCreditDueDate] = useState("");
  const [depositAmount, setDepositAmount] = useState("");
  const [splitFirst, setSplitFirst] = useState("CASH");
  const [splitSecond, setSplitSecond] = useState("MPESA");
  const [splitFirstAmount, setSplitFirstAmount] = useState("");
  const [cashReceived, setCashReceived] = useState("");
  const [processing, setProcessing] = useState(false);
  const [cashSessionId, setCashSessionId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [priceApprovals, setPriceApprovals] = useState<PriceApprovalView[]>([]);
  const [canApprovePrices, setCanApprovePrices] = useState(false);
  const [approvalReasons, setApprovalReasons] = useState<Record<string, string>>({});
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);
  const [approvalRefreshing, setApprovalRefreshing] = useState(false);
  const [approvalMessage, setApprovalMessage] = useState<string | null>(null);
  const [held, setHeld] = useState<HeldSale[]>(() => getHeldSales());
  const [picks, setPicks] = useState<string[]>([]);
  const [seenProducts, setSeenProducts] = useState<Map<string, Product>>(() => new Map());
  const searchRef = useRef<HTMLInputElement>(null);
  const checkoutRequestId = useRef<string | null>(null);

  useEffect(() => {
    const refreshConnection = () => {
      const online = navigator.onLine;
      setIsOnline(online);
      if (!online) {
          setTenderMethod("CASH");
          setCustomerName("Walk-in Customer");
          setCustomerSearch("");
          setSelectedCustomer(null);
      }
    };
    refreshConnection();
    window.addEventListener("online", refreshConnection);
    window.addEventListener("offline", refreshConnection);
    return () => {
      window.removeEventListener("online", refreshConnection);
      window.removeEventListener("offline", refreshConnection);
    };
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => setHeld(getHeldSales()), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const refreshPriceApprovals = useCallback(async (showError = false) => {
    if (!navigator.onLine) return;
    setApprovalRefreshing(true);
    try {
      const response = await fetch("/api/pos/price-approvals", { cache: "no-store" });
      const result = await response.json() as {
        success?: boolean;
        canApprove?: boolean;
        approvals?: PriceApprovalView[];
        error?: string;
      };
      if (!response.ok || !result.success || !Array.isArray(result.approvals)) {
        if (response.status === 403) {
          setCanApprovePrices(false);
          return;
        }
        throw new Error(result.error ?? "Price approvals are unavailable.");
      }
      setCanApprovePrices(result.canApprove === true);
      setPriceApprovals(result.approvals);
      setCart((current) => {
        let changed = false;
        const next = current.map((item) => {
          const approval = result.approvals?.find((candidate) =>
            candidate.productId === item.id
            && Math.round(candidate.requestedPrice * 100) === Math.round(item.unitPrice * 100)
          );
          if (!approval) return item;
          const approvalId = approval.status === "APPROVED" ? approval.id : null;
          if (
            item.approvalId === approvalId
            && item.approvalRequestId === approval.id
            && item.approvalStatus === approval.status
          ) return item;
          changed = true;
          return {
            ...item,
            approvalId,
            approvalRequestId: approval.id,
            approvalStatus: approval.status,
          };
        });
        return changed ? next : current;
      });
    } catch (error) {
      if (showError) setApprovalMessage(error instanceof Error ? error.message : "Price approvals are unavailable.");
    } finally {
      setApprovalRefreshing(false);
    }
  }, []);
  useEffect(() => {
    if (!isOnline) return;
    const initialRefresh = window.setTimeout(() => void refreshPriceApprovals(true), 0);
    const timer = window.setInterval(() => void refreshPriceApprovals(), 15_000);
    return () => {
      window.clearTimeout(initialRefresh);
      window.clearInterval(timer);
    };
  }, [isOnline, refreshPriceApprovals]);
  useEffect(() => {
    checkoutRequestId.current = null;
  }, [cart]);

  const remember = useCallback((list: Product[]) => {
    setSeenProducts((current) => {
      const next = new Map(current);
      list.forEach((product) => next.set(product.id, product));
      return next;
    });
  }, []);

  // Server-side search (fixes the old 40-product ceiling) with debounce.
  useEffect(() => {
    const timer = window.setTimeout(async () => {
      try { const list = await fetchProducts(search.trim()); remember(list); setProducts(list); setPicks(topPicks()); }
      catch (error) { setMessage(error instanceof Error ? error.message : "Failed to load products."); }
      finally { setLoading(false); }
    }, search ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [search, remember]);

  const categories = useMemo(() => ["All", ...Array.from(new Set(products.map((product) => product.category))).sort()], [products]);
  const visible = useMemo(() => products.filter((product) =>
    matchesPOSProduct(product, search)
    && (category === "All" || product.category === category)
    && (stockFilter === "all" || (stockFilter === "in" && product.qty > 0) || (stockFilter === "low" && product.qty > 0 && product.qty <= 5))
  ), [products, search, category, stockFilter]);
  const [pagination, setPagination] = useState({ key: "", page: 0 });
  const paginationKey = `${search}\u0000${category}`;
  const productPage = pagination.key === paginationKey ? pagination.page : 0;
  const productPages = Math.max(1, Math.ceil(visible.length / 24));
  const shownPage = Math.min(productPage, productPages - 1);
  const subtotal = cart.reduce((sum, item) => sum + Math.max(0, item.unitPrice * item.cartQty - item.discount), 0);
  const vat = cart.reduce((sum, item) => {
    const lineTotal = Math.max(0, item.unitPrice * item.cartQty - item.discount);
    return sum + Math.round(lineTotal * item.vatRate) / 100;
  }, 0);
  const total = subtotal + vat;
  const itemCount = cart.reduce((count, item) => count + item.cartQty, 0);
  const hasUnapprovedPrice = cart.some((item) => item.unitPrice < item.minimumPrice && !item.approvalId);
  const hasDiscountBelowMinimum = cart.some((item) => item.discount > 0 && (
    item.unitPrice < item.minimumPrice
    || item.unitPrice - item.discount / item.cartQty < item.minimumPrice
  ));
  const checkoutDisabled = processing
    || hasUnapprovedPrice
    || hasDiscountBelowMinimum
    || (!isOnline && tenderMethod !== "CASH")
    || (tenderMethod === "CASH"
      ? (isOnline && !cashSessionId) || Number(cashReceived) < total
      : tenderMethod === "CREDIT"
        ? !selectedCustomer || !creditDueDate
        : tenderMethod === "DEPOSIT"
          ? !selectedCustomer || !depositAmount || Number(depositAmount) <= 0 || Number(depositAmount) >= total
          : tenderMethod === "SPLIT"
            ? !splitFirstAmount || Number(splitFirstAmount) <= 0 || Number(splitFirstAmount) >= total || splitFirst === splitSecond
            : !paymentReference.trim());
  const cartIds = cart.map((item) => item.id);
  const together = useMemo(() => boughtTogether(cartIds).map((id) => seenProducts.get(id)).filter((p): p is Product => !!p && p.qty > 0), [cartIds, seenProducts]);
  const pickProducts = useMemo(() => picks.map((id) => seenProducts.get(id)).filter((p): p is Product => !!p && p.qty > 0).slice(0, 6), [picks, seenProducts]);

  const addToCart = useCallback((product: Product, qty = 1) => {
    if (product.qty < 1) return setMessage(`${product.name} is out of stock.`);
    navigator.vibrate?.(12);
    setCart((current) => {
      const existing = current.find((item) => item.id === product.id);
      if (existing && existing.cartQty + qty > product.qty) setMessage(`Only ${product.qty} of ${product.name} in stock.`);
      return existing
        ? current.map((item) => item.id === product.id ? { ...item, cartQty: Math.min(item.qty, item.cartQty + qty) } : item)
        : [...current, {
          ...product,
          cartQty: Math.min(product.qty, qty),
          unitPrice: product.price,
          discount: 0,
          approvalId: null,
          approvalRequestId: null,
          approvalStatus: null,
        }];
    });
  }, []);
  const updateQuantity = (id: string, quantity: number) => setCart((current) => quantity < 1 ? current.filter((item) => item.id !== id) : current.map((item) => item.id === id ? { ...item, cartQty: Math.min(item.qty, quantity) } : item));
  const clearSale = useCallback(() => {
    checkoutRequestId.current = null;
    setCart([]);
    setApprovalReasons({});
    setCustomerName("Walk-in Customer");
    setCustomerSearch("");
    setSelectedCustomer(null);
    setCashReceived("");
  }, []);
  const requestPriceApproval = async (item: CartItem) => {
    const reason = approvalReasons[item.id]?.trim() ?? "";
    if (reason.length < 3) {
      setApprovalMessage("Add a reason of at least three characters for the manager.");
      return;
    }
    setApprovalBusyId(item.id);
    setApprovalMessage(null);
    try {
      const response = await fetch("/api/pos/price-approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: item.id, requestedPrice: item.unitPrice, reason }),
      });
      const result = await response.json() as { success?: boolean; approvalId?: string; status?: PriceApprovalStatus; warning?: string; error?: string };
      const approvalId = result.approvalId;
      if (!response.ok || !result.success || !approvalId) {
        throw new Error(result.error ?? "Unable to request manager price approval.");
      }
      setCart((current) => current.map((line) => line.id === item.id
        ? { ...line, approvalId: null, approvalRequestId: approvalId, approvalStatus: result.status ?? "PENDING" }
        : line));
      if (result.warning) setApprovalMessage(result.warning);
      else setApprovalMessage("Price approval requested. The manager queue will update shortly.");
      await refreshPriceApprovals();
    } catch (error) {
      setApprovalMessage(error instanceof Error ? error.message : "Unable to request manager price approval.");
    } finally {
      setApprovalBusyId(null);
    }
  };
  const decidePriceApproval = async (approvalId: string, decision: "APPROVE" | "REJECT") => {
    setApprovalBusyId(approvalId);
    setApprovalMessage(null);
    try {
      const response = await fetch("/api/pos/price-approvals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvalId, decision }),
      });
      const result = await response.json() as { success?: boolean; warning?: string; error?: string };
      if (!response.ok || !result.success) {
        throw new Error(result.error ?? "Unable to save the manager decision.");
      }
      setApprovalMessage(result.warning ?? (decision === "APPROVE" ? "Price approved." : "Price request declined."));
      await refreshPriceApprovals();
    } catch (error) {
      setApprovalMessage(error instanceof Error ? error.message : "Unable to save the manager decision.");
    } finally {
      setApprovalBusyId(null);
    }
  };

  // Barcode (exact) -> loaded list, else ask the server. Used by scanners, camera and Enter key.
  const scanBarcode = useCallback(async (raw: string) => {
    const code = raw.trim().toLowerCase();
    if (!code) return false;
    let product = [...seenProducts.values()].find((item) => item.barcode?.trim().toLowerCase() === code);
    if (!product) {
      try {
        const found = await fetchProducts(raw.trim(), 5);
        remember(found);
        product = found.find((item) => item.barcode?.trim().toLowerCase() === code);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Barcode lookup failed.");
        return false;
      }
    }
    if (!product) { setMessage(`No product matched barcode ${raw.trim()}.`); return false; }
    addToCart(product); setSearch(""); return true;
  }, [addToCart, remember, seenProducts]);

  // Smart entry: "5 2.5mm cable" adds the single best match; otherwise shows candidates.
  const submitSearch = async () => {
    if (!search.trim()) return;
    if (await scanBarcode(search)) return;
    const { qty, query } = parseSmartLine(search);
    try {
      const found = await fetchProducts(query, 10); remember(found);
      const inStock = found.filter((item) => item.qty > 0);
      const exact = inStock.filter((item) => item.sku.toLowerCase() === query.toLowerCase());
      const best = exact.length === 1 ? exact[0] : inStock.length === 1 ? inStock[0] : null;
      if (best) { addToCart(best, qty); setSearch(""); } else { setSearch(query); setMessage(found.length ? "Several matches: tap the right one." : "No match found."); }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Search failed."); }
  };

  // Hardware scanners type fast and end with Enter, so catch them even when no field is focused.
  useEffect(() => {
    let buffer = ""; let last = 0;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if (event.key === "F2" || (event.key === "/" && !typing)) { event.preventDefault(); searchRef.current?.focus(); return; }
      if (event.key === "Escape") { setSearch(""); return; }
      if (typing) return;
      const now = Date.now();
      if (event.key === "Enter") { if (buffer.length >= 6) void scanBarcode(buffer); buffer = ""; return; }
      if (event.key.length === 1) { buffer = now - last > 60 ? event.key : buffer + event.key; last = now; }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [scanBarcode]);

  const holdSale = () => {
    if (!cart.length) return;
    const sale = createHeldSale({
      id: `held-${Date.now()}`,
      customerName: selectedCustomer?.name ?? customerName,
      cart: cart.map((item) => ({ id: item.id, name: item.name, quantity: item.cartQty, price: item.price })),
      subtotal,
      vat,
      total,
      createdAt: new Date().toISOString(),
    });
    const next = upsertHeldSale(sale);
    setHeld(next);
    clearSale();
    setMessage(`Sale held for ${sale.customerName}.`);
  };
  const recallSale = (sale: HeldSale) => {
    if (cart.length) return setMessage("Finish or hold the  before recalling another.");
    const restored = sale.cart
      .map((item) => {
        const product = seenProducts.get(item.id) ?? products.find((entry) => entry.id === item.id);
        if (!product || product.qty < 1) return null;
        return {
          ...product,
          cartQty: Math.min(item.quantity, product.qty),
          unitPrice: item.price,
          discount: 0,
          approvalId: null,
          approvalRequestId: null,
          approvalStatus: null,
        };
      })
      .filter((item): item is CartItem => item !== null);
    setCart(restored);
    setCustomerName(sale.customerName);
    setCustomerSearch(sale.customerName === "Walk-in Customer" ? "" : sale.customerName);
    setSelectedCustomer(null);
    setHeld(removeHeldSale(sale.id));
    if (restored.length < sale.cart.length) setMessage("Some held-sale items are unavailable or out of stock.");
    else setMessage(`Held sale for ${sale.customerName} restored.`);
  };

  const saveQuotation = async () => {
    if (!cart.length) return setMessage("Add at least one item before saving a quotation.");
    try {
      setProcessing(true);
      const response = await fetch("/api/admin/business-documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentType: "QUOTATION",
          documentTitle: "POS quotation",
          counterpartyType: selectedCustomer ? "CUSTOMER" : "CUSTOMER",
          customerName: selectedCustomer?.name ?? (customerName === "Walk-in Customer" ? null : customerName),
          customerContact: selectedCustomer?.phone ?? null,
          issueDate: new Date().toISOString().slice(0, 10),
          dueDate: null,
          discount: cart.reduce((sum, item) => sum + item.discount, 0),
          tax: vat,
          notes: "Created from the POS cart.",
          lineItems: cart.map((item) => ({
            productId: item.id,
            name: item.name,
            sku: item.sku,
            quantity: item.cartQty,
            unitPrice: item.unitPrice,
          })),
        }),
      });
      const result = await response.json() as { data?: { document_number: string }; error?: string };
      if (!response.ok || !result.data) throw new Error(result.error ?? "Unable to save the quotation.");
      setMessage(`Quotation ${result.data.document_number} saved. Stock and payments remain unchanged.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save the quotation.");
    } finally {
      setProcessing(false);
    }
  };

  const completeSale = async () => {
    if (!cart.length) return setMessage("Cart is empty.");
    if (!isOnline && tenderMethod !== "CASH") return setMessage("Only cash sales can be queued while offline.");
    if (isOnline && tenderMethod === "CASH" && !cashSessionId) return setMessage("Open a cash session before accepting cash.");
    if (cart.some((item) => item.unitPrice < item.minimumPrice && !item.approvalId)) {
      return setMessage("A manager must approve every price below the product minimum before checkout.");
    }
    if (cart.some((item) => item.discount > 0 && (
      item.unitPrice < item.minimumPrice
      || item.unitPrice - item.discount / item.cartQty < item.minimumPrice
    ))) {
      return setMessage("Discounts cannot reduce the price below the product minimum. Set a lower unit price and request manager approval.");
    }
    const cashAmount = Number(cashReceived);
    if (tenderMethod === "CASH" && (!Number.isFinite(cashAmount) || cashAmount < total)) {
      return setMessage("Enter the cash amount received; it must cover the current sale total.");
    }
    if (tenderMethod === "CASH" && Math.round(cashAmount * 100) !== cashAmount * 100) {
      return setMessage("Cash received must use no more than two decimal places.");
    }
    const requestId = checkoutRequestId.current ?? window.crypto.randomUUID();
    checkoutRequestId.current = requestId;
    const payload = {
      requestId,
      customerId: selectedCustomer?.id ?? null,
      customerName,
      phone: selectedCustomer?.phone ?? null,
      items: cart.map((item) => ({
        productId: item.id,
        quantity: item.cartQty,
        unitPrice: item.unitPrice,
        discount: item.discount,
        approvalId: item.approvalId,
      })),
    };
    try {
      setProcessing(true); setMessage(null);
      if (tenderMethod === "CASH") {
        if (!isOnline) {
          const hasCustomLine = cart.some((item) => item.unitPrice !== item.price || item.discount > 0);
          if (hasCustomLine) throw new Error("Custom prices and discounts cannot be queued offline until server sync support is available.");
          const access = await getCentreOfflineAccess();
          if (!access?.userId || !access.permissions.includes("orders.create")) {
            throw new Error("This device has no saved staff access for offline cash sales. Connect and sign in to Centre first.");
          }
          await enqueueSale({
            customerId: null,
            customerName: "Walk-in Customer",
            cashReceived: cashAmount,
            subtotal,
            vat,
            total,
            paymentMethod: "cash",
            items: cart.map((item) => ({ productId: item.id, quantity: item.cartQty })),
          }, access.userId);
          clearSale();
          setMessage("Cash sale saved on this device. It will sync when connected and a cash session is open.");
          return;
        }
        const response = await fetch("/api/pos/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            requestId,
            customerId: selectedCustomer?.id ?? null,
            cashReceived: cashAmount,
            subtotal,
            vat,
            total,
            paymentMode: "CASH",
            paymentMethod: "CASH",
            items: cart.map((item) => ({
              productId: item.id,
              quantity: item.cartQty,
              unitPrice: item.unitPrice,
              discount: item.discount,
              approvalId: item.approvalId,
            })),
          }),
        });
        const result: unknown = await response.json();
        const parsedResult = cashCheckoutResponseSchema.safeParse(result);
        if (!response.ok || !parsedResult.success) {
          const error = typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
            ? result.error
            : "Unable to record the cash sale.";
          throw new Error(error);
        }
        const { receipt, change } = parsedResult.data;
        showPOSReceiptEffect({ ...receipt, currency: APP_CURRENCY, autoPrint: true });
        window.dispatchEvent(new Event("dantown-pos-cash-session-refresh"));
        clearSale();
        setMessage(`Cash sale recorded. Change due: ${money(change)}.${receiptEmailNotice(parsedResult.data.receiptEmail)}`);
        return;
      }
      if (tenderMethod === "CREDIT" && (!selectedCustomer || !selectedCustomer.phone || !creditDueDate)) {
        throw new Error("Credit sales require a named customer with a phone number and a due date.");
      }
      if (tenderMethod === "DEPOSIT" && !selectedCustomer) {
        throw new Error("Deposit sales require a named customer.");
      }
      if (tenderMethod === "DEPOSIT" && (!depositAmount || Number(depositAmount) <= 0 || Number(depositAmount) >= total)) {
        throw new Error("Enter a deposit greater than zero and below the sale total.");
      }
      if (tenderMethod === "SPLIT" && (!splitFirstAmount || Number(splitFirstAmount) <= 0 || Number(splitFirstAmount) >= total)) {
        throw new Error("Enter two positive split amounts and ensure the first amount leaves a balance.");
      }
      const method = tenderMethod === "MPESA_PAYBILL" || tenderMethod === "MPESA_TILL" || tenderMethod === "MPESA_PHONE"
        ? "MPESA"
        : tenderMethod === "BANK"
          ? "BANK_TRANSFER"
          : tenderMethod === "CARD"
            ? "CARD"
            : "PAY_ON_PICKUP";
      const splitPayments = tenderMethod === "SPLIT"
        ? [
            { method: splitFirst as "CASH" | "MPESA" | "CARD" | "BANK_TRANSFER", amount: Number(splitFirstAmount) },
            { method: splitSecond as "CASH" | "MPESA" | "CARD" | "BANK_TRANSFER", amount: Math.round((total - Number(splitFirstAmount)) * 100) / 100 },
          ]
        : undefined;
      if (splitPayments && splitPayments[0].method === splitPayments[1].method) {
        throw new Error("Choose a second split method different from the first.");
      }
      const response = await fetch("/api/pos/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId,
          customerId: selectedCustomer?.id ?? null,
          cashReceived: 0,
          subtotal,
          vat,
          total,
          paymentMode: tenderMethod === "SPLIT" ? "SPLIT" : tenderMethod === "CREDIT" ? "CREDIT" : tenderMethod === "DEPOSIT" ? "DEPOSIT" : "MANUAL",
          paymentMethod: method,
          paymentReference: paymentReference.trim() || null,
          depositAmount: tenderMethod === "DEPOSIT" ? Number(depositAmount) : undefined,
          creditDueDate: tenderMethod === "CREDIT" ? creditDueDate : undefined,
          splitPayments,
          items: payload.items,
        }),
      });
      const result: unknown = await response.json();
      const parsedResult = manualCheckoutResponseSchema.safeParse(result);
      if (!response.ok || !parsedResult.success) {
        const error = typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
          ? result.error
          : "Unable to record the POS payment.";
        throw new Error(error);
      }
      if (parsedResult.data.receipt) {
        showPOSReceiptEffect({ ...parsedResult.data.receipt, currency: APP_CURRENCY, autoPrint: true });
      }
      clearSale();
      setPaymentReference("");
      setDepositAmount("");
      setCreditDueDate("");
      setSplitFirstAmount("");
      const checkoutMessage = tenderMethod === "CREDIT"
        ? `Credit sale recorded. Balance: ${money(parsedResult.data.balance ?? total)}${parsedResult.data.dueDate ? ` · Due ${parsedResult.data.dueDate}` : ""}.`
        : tenderMethod === "DEPOSIT"
          ? `Deposit recorded. Balance remaining: ${money(parsedResult.data.receipt?.balanceDue ?? Math.max(0, total - Number(depositAmount)))}.`
          : "Manual payment recorded. Settlement was not confirmed automatically.";
      setMessage(`${checkoutMessage}${receiptEmailNotice(parsedResult.data.receiptEmail)}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : `Unable to complete ${tenderMethod.toLowerCase()} checkout.`);
    } finally { setProcessing(false); }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "F8") { event.preventDefault(); void completeSale(); } if (event.key === "F4") { event.preventDefault(); holdSale(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const ProductTile = ({ product, compact = false }: { product: Product; compact?: boolean }) => (
    <button type="button" className={`px-tile ${compact ? "compact" : ""} ${product.qty === 0 ? "out" : ""}`} onClick={() => addToCart(product)} disabled={!product.qty}>
      {!compact && <span className="px-tile-img">{product.imageUrl ? <img src={product.imageUrl} alt="" loading="lazy" /> : <b>{product.name.charAt(0)}</b>}</span>}
      <span className="px-tile-name">{product.name}</span>
      <span className="px-tile-meta">{[product.category, product.sku].filter(Boolean).join(" · ")}</span>
      <span className="px-tile-foot"><strong>{money(product.price)}</strong><em className={product.qty === 0 ? "out" : product.qty <= 5 ? "low" : ""}>{product.qty === 0 ? "Out" : product.qty <= 5 ? `Only ${product.qty} left` : `${product.qty} in stock`}</em></span>
    </button>
  );

  return <div className="px-pos-page">
    <header className="px-page-heading">
      <div>
        <p className="px-page-eyebrow">DANTOWN ELECTRICAL / OPERATIONS</p>
        <h1>Smart checkout</h1>
        <p>Search the live catalogue, build a sale, and complete it through the current POS workflow.</p>
      </div>
      <span className={`px-register-status${isOnline ? " is-online" : " is-offline"}`}>
        <span aria-hidden="true" />
        {isOnline ? "Register online" : "Offline cash sales"}
      </span>
    </header>

    <div className="px-register">
    {message && <div className="px-toast" role="status"><AlertCircle size={18} /><span>{message}</span><button type="button" onClick={() => setMessage(null)} aria-label="Dismiss">×</button></div>}
    {!isOnline && <div className="px-toast" role="status"><AlertCircle size={18} /><span>Offline mode: saved catalogue browsing and cash-sale queueing are available.</span></div>}

    <section className="px-catalog">
      <div className="px-panel-heading">
        <div><span>PRODUCT CATALOGUE</span><h2>Find products</h2></div>
        <p>Live prices and available stock</p>
      </div>
      <div className="px-search">
        <Search size={18} />
        <input ref={searchRef} value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void submitSearch(); }} placeholder="Search, scan a barcode, or type “5 2.5mm cable”" aria-label="Search products" />
        <CameraBarcodeScanner onDetected={(code) => void scanBarcode(code)} />
      </div>
      <p className="px-hint"><Sparkles size={12} /> Smart entry adds the best match · <kbd>F2</kbd> search · <kbd>F4</kbd> hold · <kbd>F8</kbd> pay</p>
      {!search && pickProducts.length > 0 && <div className="px-picks"><h3>Your quick picks</h3><div>{pickProducts.map((product) => <ProductTile key={product.id} product={product} compact />)}</div></div>}
      <div className="px-chips">{categories.map((name) => <button type="button" key={name} className={category === name ? "active" : ""} onClick={() => setCategory(name)}>{name}</button>)}</div>
      <div className="px-catalog-tools">
        <div className="px-chips" aria-label="Stock filter">
          <button type="button" className={stockFilter === "all" ? "active" : ""} onClick={() => setStockFilter("all")}>All stock</button>
          <button type="button" className={stockFilter === "in" ? "active" : ""} onClick={() => setStockFilter("in")}>In stock</button>
          <button type="button" className={stockFilter === "low" ? "active" : ""} onClick={() => setStockFilter("low")}>Low stock</button>
        </div>
        <div className="px-view-toggle" aria-label="Product layout">
          <button type="button" className={viewMode === "grid" ? "active" : ""} onClick={() => setViewMode("grid")} aria-label="Grid view">Grid</button>
          <button type="button" className={viewMode === "list" ? "active" : ""} onClick={() => setViewMode("list")} aria-label="List view">List</button>
        </div>
      </div>
      <div className={viewMode === "list" ? "px-grid px-grid-list" : "px-grid"}>{loading ? <p className="px-empty">Loading products…</p> : visible.length ? visible.slice(shownPage * 24, (shownPage + 1) * 24).map((product) => <ProductTile key={product.id} product={product} />) : <p className="px-empty">No products match “{search}”.</p>}</div>
      {productPages > 1 && <div className="dk-picker-bar">
        <button type="button" disabled={shownPage === 0} onClick={() => setPagination({ key: paginationKey, page: shownPage - 1 })}>Previous</button>
        <span>Page {shownPage + 1} of {productPages}</span>
        <button type="button" disabled={shownPage >= productPages - 1} onClick={() => setPagination({ key: paginationKey, page: shownPage + 1 })}>Next</button>
      </div>}
    </section>

    <aside className="px-cart" id="pos-cart-section">
      <div className="px-cart-head"><div><h2>Current sale</h2><span className="px-cart-count">{itemCount} item{itemCount === 1 ? "" : "s"}</span></div><div>
        {held.length > 0 && <details className="px-held"><summary><Play size={14} /> Held ({held.length})</summary><div className="px-held-list">{held.map((sale) => <div className="px-held-item" key={sale.id}><button type="button" className="px-held-recall" onClick={() => recallSale(sale)}><span>{sale.customerName} · {sale.cart.length} item{sale.cart.length === 1 ? "" : "s"}</span><small>{new Date(sale.updatedAt).toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit" })}</small></button><button type="button" className="px-held-remove" aria-label={`Remove held sale for ${sale.customerName}`} onClick={() => setHeld(removeHeldSale(sale.id))}><Trash2 size={14} /></button></div>)}</div></details>}
        {cart.length > 0 && <><button type="button" className="px-ghost" onClick={holdSale}><Pause size={14} /> Hold</button><button type="button" className="px-ghost" onClick={clearSale}>Clear</button></>}
      </div></div>
      <div className="px-checkout">
        {isOnline ? <CashSessionPanel onSessionChange={setCashSessionId} /> : <p className="px-offline-note">Offline cash sales are saved on this device. Open a cash session after reconnecting to sync them.</p>}
      </div>

      <div className="px-lines">{cart.length === 0 ? <p className="px-empty"><ShoppingCart size={26} /><br />Scan or search to start a sale</p> : cart.map((item) => <div key={item.id} className="px-line">
        <div><strong>{item.name}</strong><small>{item.sku}</small></div>
        <b>{money(Math.max(0, item.unitPrice * item.cartQty - item.discount))}</b>
        <div className="px-line-price">
          <label>Unit price
            <input
              type="number"
              min="0"
              step="0.01"
              value={item.unitPrice}
              onChange={(event) => {
                const unitPrice = Math.max(0, Number(event.target.value) || 0);
                setCart((current) => current.map((line) => line.id === item.id
                  ? { ...line, unitPrice, approvalId: null, approvalRequestId: null, approvalStatus: null }
                  : line));
                setApprovalReasons((current) => ({ ...current, [item.id]: "" }));
              }}
              aria-label={`Selling price for ${item.name}`}
            />
          </label>
          <label>Discount
            <input
              type="number"
              min="0"
              step="0.01"
              value={item.discount}
              onChange={(event) => setCart((current) => current.map((line) => line.id === item.id
                ? { ...line, discount: Math.max(0, Number(event.target.value) || 0) }
                : line))}
              aria-label={`Discount for ${item.name}`}
            />
          </label>
        </div>
        {item.unitPrice < item.minimumPrice && <div className="px-price-approval" role="group" aria-label={`Price approval for ${item.name}`}>
          <p aria-live="polite">
            {item.approvalId
              ? `Manager approved ${money(item.unitPrice)}.`
              : item.approvalStatus === "PENDING"
                ? `Approval pending. Minimum price: ${money(item.minimumPrice)}.`
                : item.approvalStatus === "REJECTED"
                  ? `Request declined. Minimum price: ${money(item.minimumPrice)}.`
                  : `Below minimum price of ${money(item.minimumPrice)}. Manager approval required.`}
          </p>
          {!item.approvalId && item.approvalStatus !== "PENDING" && <div className="px-price-approval-request">
            <label>Reason for lower price
              <textarea
                maxLength={500}
                value={approvalReasons[item.id] ?? ""}
                onChange={(event) => setApprovalReasons((current) => ({ ...current, [item.id]: event.target.value }))}
                aria-label={`Reason for lower price on ${item.name}`}
              />
            </label>
            <button
              type="button"
              onClick={() => void requestPriceApproval(item)}
              disabled={!isOnline || approvalBusyId === item.id}
            >
              {approvalBusyId === item.id ? "Requesting…" : "Request manager approval"}
            </button>
          </div>}
          {item.approvalStatus === "PENDING" && <button
            type="button"
            className="px-approval-refresh"
            onClick={() => void refreshPriceApprovals(true)}
            disabled={!isOnline || approvalRefreshing}
          >
            {approvalRefreshing ? "Checking…" : "Refresh approval status"}
          </button>}
        </div>}
        <div className="px-qty"><button type="button" onClick={() => updateQuantity(item.id, item.cartQty - 1)} aria-label="Decrease"><Minus size={14} /></button><input type="number" min={1} max={item.qty} value={item.cartQty} onChange={(event) => updateQuantity(item.id, Number(event.target.value))} aria-label="Quantity" /><button type="button" onClick={() => updateQuantity(item.id, item.cartQty + 1)} aria-label="Increase"><Plus size={14} /></button><button type="button" className="danger" onClick={() => updateQuantity(item.id, 0)} aria-label="Remove"><Trash2 size={14} /></button></div>
      </div>)}</div>

      {canApprovePrices && <section className="px-approval-queue" aria-labelledby="px-approval-title">
        <div className="px-approval-queue-head">
          <h3 id="px-approval-title">Manager price approvals</h3>
          <button type="button" onClick={() => void refreshPriceApprovals(true)} disabled={approvalRefreshing}>
            {approvalRefreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        {priceApprovals.length === 0
          ? <p className="px-approval-empty">No pending price requests.</p>
          : priceApprovals.map((approval) => <article className="px-approval-item" key={approval.id}>
            <div>
              <strong>{approval.productName}</strong>
              <small>{approval.sku} · Requested by {approval.requestedByName}</small>
              <p>{approval.reason}</p>
              <span>Requested {money(approval.requestedPrice)} · Minimum {money(approval.minimumPrice)}</span>
            </div>
            <div className="px-approval-actions">
              {approval.requestedByCurrentUser
                ? <span>You cannot approve your own request.</span>
                : <>
                  <button
                    type="button"
                    onClick={() => void decidePriceApproval(approval.id, "APPROVE")}
                    disabled={approvalBusyId === approval.id}
                  >{approvalBusyId === approval.id ? "Saving…" : "Approve"}</button>
                  <button
                    type="button"
                    className="reject"
                    onClick={() => void decidePriceApproval(approval.id, "REJECT")}
                    disabled={approvalBusyId === approval.id}
                  >Reject</button>
                </>}
            </div>
          </article>)}
        {approvalMessage && <p className="px-approval-message" role="status">{approvalMessage}</p>}
      </section>}
      {!canApprovePrices && approvalMessage && <p className="px-approval-message" role="status">{approvalMessage}</p>}

      {together.length > 0 && <div className="px-together"><h3><Sparkles size={13} /> Often bought together</h3><div>{together.map((product) => <button type="button" key={product.id} onClick={() => addToCart(product)}>+ {product.name}<small>{money(product.price)}</small></button>)}</div></div>}

      {cart.length > 0 && <div className="px-checkout">
        <div className="px-field">
          {isOnline ? (
            <SharedLookup
              kind="customer"
              label="Customer"
              value={customerSearch || customerName}
              placeholder="Customer (optional)"
              onChange={(value) => {
                setCustomerSearch(value);
                setCustomerName(value || "Walk-in Customer");
                setSelectedCustomer(null);
              }}
              onSelect={(customer) => {
                setSelectedCustomer({ id: customer.id, name: customer.title, phone: customer.phone ?? null, email: customer.email ?? null });
                setCustomerName(customer.title);
                setCustomerSearch(customer.title);
              }}
              onAddNew={() => router.push("/admin/customers")}
            />
          ) : <input value="Walk-in Customer" readOnly aria-label="Customer" />}
        </div>
        <div className="px-tenders" aria-label="Payment method">
          <button type="button" className={tenderMethod === "CASH" ? "active" : ""} onClick={() => setTenderMethod("CASH")}>
            <Banknote size={18} /> Cash
          </button>
          <button type="button" className={tenderMethod === "MPESA_PAYBILL" ? "active" : ""} onClick={() => setTenderMethod("MPESA_PAYBILL")} disabled={!isOnline}>M-Pesa<br />Paybill</button>
          <button type="button" className={tenderMethod === "MPESA_TILL" ? "active" : ""} onClick={() => setTenderMethod("MPESA_TILL")} disabled={!isOnline}>M-Pesa<br />Till</button>
          <button type="button" className={tenderMethod === "MPESA_PHONE" ? "active" : ""} onClick={() => setTenderMethod("MPESA_PHONE")} disabled={!isOnline}>M-Pesa<br />Phone</button>
          <button type="button" className={tenderMethod === "CARD" ? "active" : ""} onClick={() => setTenderMethod("CARD")} disabled={!isOnline}><CreditCard size={18} /> Card</button>
          <button type="button" className={tenderMethod === "BANK" ? "active" : ""} onClick={() => setTenderMethod("BANK")} disabled={!isOnline}>Bank</button>
          <button type="button" className={tenderMethod === "CREDIT" ? "active" : ""} onClick={() => setTenderMethod("CREDIT")} disabled={!isOnline}>Credit</button>
          <button type="button" className={tenderMethod === "DEPOSIT" ? "active" : ""} onClick={() => setTenderMethod("DEPOSIT")} disabled={!isOnline}>Deposit</button>
          <button type="button" className={tenderMethod === "SPLIT" ? "active" : ""} onClick={() => setTenderMethod("SPLIT")} disabled={!isOnline}>Split</button>
        </div>
        {tenderMethod === "CASH" ? (
          <label className="px-field">
            <input
              type="number"
              min={total}
              step="0.01"
              inputMode="decimal"
              value={cashReceived}
              onChange={(event) => setCashReceived(event.target.value)}
              placeholder={`Cash received (at least ${money(total)})`}
              aria-label="Cash received from customer"
              required
            />
            {Number(cashReceived) >= total && <small>Change due: {money(Number(cashReceived) - total)}</small>}
          </label>
        ) : (
          <div className="px-manual-payments">
            {["MPESA_PAYBILL","MPESA_TILL","MPESA_PHONE","CARD","BANK"].includes(tenderMethod) && (
              <label className="px-field">Payment reference / confirmation
                <input value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} placeholder="Transaction code or statement reference" required />
                <small>Without a live provider integration, this is recorded as manually confirmed.</small>
              </label>
            )}
            {tenderMethod === "CREDIT" && (
              <div className="px-splitrow">
                <label>Credit due date<input type="date" value={creditDueDate} min={new Date().toISOString().slice(0,10)} onChange={(event) => setCreditDueDate(event.target.value)} required /></label>
                <p className="px-offline-note">Credit is only allowed for a named customer with a phone number and remaining credit limit.</p>
              </div>
            )}
            {tenderMethod === "DEPOSIT" && (
              <>
                <label className="px-field">Deposit paid
                  <input type="number" min="0.01" max={total} step="0.01" value={depositAmount} onChange={(event) => setDepositAmount(event.target.value)} required />
                  <small>Balance remaining: {money(Math.max(0, total - Number(depositAmount || 0)))}</small>
                </label>
                <p className="px-offline-note">Select a customer so the remaining balance can be tracked against their credit limit.</p>
              </>
            )}
            {tenderMethod === "SPLIT" && (
              <div className="px-splitrow">
                <label>First method<select value={splitFirst} onChange={(event) => setSplitFirst(event.target.value)}><option value="CASH">Cash</option><option value="MPESA">M-Pesa</option><option value="CARD">Card</option><option value="BANK_TRANSFER">Bank</option></select></label>
                <label>First amount<input type="number" min="0.01" max={total} step="0.01" value={splitFirstAmount} onChange={(event) => setSplitFirstAmount(event.target.value)} required /></label>
                <label>Second method<select value={splitSecond} onChange={(event) => setSplitSecond(event.target.value)}><option value="CASH">Cash</option><option value="MPESA">M-Pesa</option><option value="CARD">Card</option><option value="BANK_TRANSFER">Bank</option></select></label>
                <p className="px-change">Remaining <b>{money(Math.max(0, total - Number(splitFirstAmount || 0)))}</b></p>
              </div>
            )}
          </div>
        )}
        <div className="px-totals"><p><span>Subtotal</span><b>{money(subtotal)}</b></p><p><span>VAT</span><b>{money(vat)}</b></p></div>
        <button
          type="button"
          className="px-pay"
          onClick={completeSale}
          disabled={checkoutDisabled}
        >
          <span>{processing
            ? tenderMethod === "CASH" ? "Recording cash sale…" : "Recording payment…"
            : tenderMethod === "CASH" ? "Confirm cash received" : tenderMethod === "CREDIT" ? "Record credit sale" : tenderMethod === "DEPOSIT" ? "Record deposit" : tenderMethod === "SPLIT" ? "Record split payment" : "Confirm manually"}</span>
          <strong>{money(total)}</strong>
        </button>
      </div>}
    </aside>
    <nav className="px-action-bar" aria-label="POS main actions">
      <button type="button" onClick={clearSale}><Plus size={18} /><span>New sale</span></button>
      <button type="button" onClick={holdSale} disabled={!cart.length}><Pause size={18} /><span>Hold</span></button>
      <button type="button" onClick={() => {
        const heldMenu = document.querySelector<HTMLDetailsElement>(".px-held");
        if (heldMenu) heldMenu.open = true;
      }} disabled={!held.length}><Play size={18} /><span>Recall</span></button>
      <button type="button" onClick={() => void saveQuotation()} disabled={!cart.length || processing}><FileText size={18} /><span>Quotation</span></button>
      <button type="button" className="px-action-pay" onClick={() => void completeSale()} disabled={!cart.length || checkoutDisabled}><CreditCard size={18} /><span>Pay</span><strong>{money(total)}</strong></button>
    </nav>
    {itemCount > 0 && <button type="button" className="px-mobile-cart" onClick={() => document.getElementById("pos-cart-section")?.scrollIntoView({ behavior: "smooth" })}><ShoppingCart size={18} /><span>View cart</span><strong>{itemCount} · {money(total)}</strong></button>}
    </div>
  </div>;
}
