import { paidMarketMessage, supportsPaidMarket } from "./paid-market";
import { formatMinorCurrency } from "./currency";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  FileDown,
  Gift,
  Loader2,
  LockKeyhole,
  ReceiptText,
  RefreshCcw,
  ShoppingCart,
  Tag,
  Trash2,
  WalletCards,
} from "lucide-react";
import { toast } from "@/lib/toast";
import {
  api,
  useAccount,
  authorOf,
  bookPath,
  productPath,
  type CatalogBook,
  downloadBlob,
} from "./client";
import { BookArt } from "./Store";
import { reportSoundsConversion, soundsCheckoutReferral } from "./cove-sounds-attribution";
import { RequestFailure } from "./RequestFailure";

declare global {
  interface Window {
    Stripe?: (key: string, opts?: any) => any;
  }
}

type CartItem = {
  book: CatalogBook;
  offer: {
    id: string;
    currency: string;
    amountMinor: number;
    listAmountMinor: number;
    promotion?: any;
  };
  available: boolean;
  stalePrice: boolean;
  addedAt: string;
};
type Cart = { items: CartItem[]; currency: string | null; subtotalMinor: number };
type Quote = {
  id: string;
  expiresAt: string;
  currency: string;
  items: any[];
  subtotalMinor: number;
  promo: null | { label: string; amountMinor: number };
  taxMinor: number;
  taxInclusiveMinor: number;
  taxBreakdown: any[];
  giftCardMinor: number;
  storeCreditMinor: number;
  totalMinor: number;
  stripeDueMinor: number;
  priceChanged: boolean;
};
type Config = {
  publishableKey: string;
  stripeReady: boolean;
  taxEnabled: boolean;
  captureMethod: string;
  merchantName: string;
};
type PaymentSetup = {
  orderId: string;
  status: string;
  clientSecret: string | null;
  paymentIntentId?: string;
  stripeDueMinor: number;
  currency: string;
};
const money = (n: number, currency: string) => formatMinorCurrency(n, currency || "USD");

export function CartPage() {
  const { data, signIn } = useAccount(),
    qc = useQueryClient();
  const cart = useQuery<Cart>({
    queryKey: ["cart", data.user?.id],
    queryFn: () => api("/cart"),
    enabled: !!data.user,
  });
  if (!data.user)
    return (
      <div className="empty-state">
        <ShoppingCart />
        <h2>Your cart follows your account.</h2>
        <p>Sign in to keep a persistent cart across devices.</p>
        <button className="button gold" onClick={signIn}>
          Log in
        </button>
      </div>
    );
  if (cart.isLoading)
    return (
      <div className="empty-state">
        <Loader2 className="spin" />
        <p>Loading your cart…</p>
      </div>
    );
  if (cart.isError) return <RequestFailure error={cart.error} retry={() => void cart.refetch()} />;
  const c = cart.data || { items: [], currency: null, subtotalMinor: 0 };
  if (!c.items.length)
    return (
      <div className="empty-state">
        <ShoppingCart />
        <h2>Your cart is empty.</h2>
        <p>Paid editions you add will stay here until you check out or remove them.</p>
        <a className="button gold" href="/">
          Browse the bookstore
        </a>
      </div>
    );
  return (
    <div className="commerce-page">
      <div className="page-eyebrow">SECURE CHECKOUT</div>
      <div className="page-heading">
        <div>
          <h1>
            Your cart<span className="gold-text">.</span>
          </h1>
          <p>Prices and territorial availability are revalidated again before payment.</p>
        </div>
      </div>
      <div className="cart-layout">
        <section className="cart-items">
          {c.items.map((item) => (
            <article
              className={`cart-line ${!item.available ? "unavailable" : ""}`}
              key={String(item.book.productId || item.book.id)}
            >
              <BookArt book={item.book} />
              <div className="cart-line-main">
                <a href={productPath(item.book)}>
                  <h2>{item.book.title}</h2>
                </a>
                <p>{authorOf(item.book)}</p>
                {!item.available && (
                  <span className="commerce-warning">
                    <AlertCircle size={14} />
                    No longer available in this storefront
                  </span>
                )}
                {item.stalePrice && item.available && (
                  <span className="commerce-warning">
                    <RefreshCcw size={14} />
                    Price changed since this item was added; checkout will use the current price.
                  </span>
                )}
              </div>
              <div className="cart-line-price">
                {item.offer ? (
                  <strong>{money(item.offer.amountMinor, item.offer.currency)}</strong>
                ) : (
                  <strong>Unavailable</strong>
                )}
                <button
                  className="text-link danger"
                  onClick={async () => {
                    try {
                      await api(
                        `/cart/item/${encodeURIComponent(String(item.book.productId))}`,
                        "DELETE",
                      );
                      await qc.invalidateQueries({ queryKey: ["cart"] });
                      toast.success("Removed from cart");
                    } catch (e) {
                      toast.error((e as Error).message);
                    }
                  }}
                >
                  <Trash2 size={15} />
                  Remove
                </button>
              </div>
            </article>
          ))}
        </section>
        <aside className="order-summary">
          <span className="small-label">ORDER SUMMARY</span>
          <div className="summary-row">
            <span>Subtotal</span>
            <strong>{c.currency ? money(c.subtotalMinor, c.currency) : "—"}</strong>
          </div>
          <p className="muted small">
            Taxes, promotions, gift cards, and store credit are calculated at checkout from your
            billing location.
          </p>
          <a
            className={`button gold wide ${c.items.some((i) => !i.available) ? "is-disabled" : ""}`}
            aria-disabled={c.items.some((i) => !i.available)}
            href={c.items.some((i) => !i.available) ? undefined : "/checkout"}
          >
            Continue to checkout <ArrowRight size={16} />
          </a>
        </aside>
      </div>
    </div>
  );
}

let stripeScript: Promise<void> | null = null;
function loadStripeJs() {
  if (typeof window === "undefined") return Promise.reject(new Error("Stripe requires a browser."));
  if (window.Stripe) return Promise.resolve();
  if (stripeScript) return stripeScript;
  stripeScript = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://js.stripe.com/v3/"]',
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Stripe.js could not load.")), {
        once: true,
      });
      return;
    }
    const s = document.createElement("script");
    s.src = "https://js.stripe.com/v3/";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Stripe.js could not load."));
    document.head.appendChild(s);
  });
  return stripeScript;
}

export function CheckoutPage() {
  const { data, signIn } = useAccount(),
    config = useQuery<Config>({
      queryKey: ["checkout-config"],
      queryFn: () => api("/checkout/config"),
    }),
    cart = useQuery<Cart>({
      queryKey: ["cart", data.user?.id],
      queryFn: () => api("/cart"),
      enabled: !!data.user,
    });
  const [address, setAddress] = useState({
      name: data.user?.name || "",
      line1: "",
      line2: "",
      city: "",
      state: "",
      postalCode: "",
      country: "US",
    }),
    [promo, setPromo] = useState(""),
    [gift, setGift] = useState(""),
    [useCredit, setUseCredit] = useState(true),
    [quote, setQuote] = useState<Quote | null>(null),
    [payment, setPayment] = useState<PaymentSetup | null>(null),
    [busy, setBusy] = useState(""),
    [paymentError, setPaymentError] = useState("");
  const paymentMount = useRef<HTMLDivElement | null>(null),
    stripeRef = useRef<any>(null),
    elementsRef = useRef<any>(null),
    elementRef = useRef<any>(null);
  useEffect(() => {
    if (data.user?.name && !address.name)
      setAddress((a) => ({ ...a, name: data.user!.name || "" }));
  }, [data.user?.name]);
  useEffect(() => {
    if (typeof location === "undefined" || !data.user) return;
    const recover = new URLSearchParams(location.search).get("recover");
    if (!recover) return;
    setBusy("recover");
    api<any>(`/checkout/recover/${encodeURIComponent(recover)}`)
      .then((x) => {
        if (x.clientSecret)
          setPayment({
            orderId: x.orderId,
            status: x.status,
            clientSecret: x.clientSecret,
            stripeDueMinor: x.amountMinor,
            currency: x.currency,
          });
        else location.assign(`/orders?order=${encodeURIComponent(recover)}`);
      })
      .catch((e) => {
        setPaymentError(e.message);
        toast.error(e.message);
      })
      .finally(() => setBusy(""));
  }, [data.user?.id]);
  useEffect(() => {
    let disposed = false;
    (async () => {
      if (!payment?.clientSecret || !config.data?.publishableKey || !paymentMount.current) return;
      try {
        await loadStripeJs();
        if (disposed || !window.Stripe) return;
        elementRef.current?.destroy?.();
        const stripe = window.Stripe(config.data.publishableKey),
          elements = stripe.elements({
            clientSecret: payment.clientSecret,
            appearance: {
              theme: "night",
              variables: { colorPrimary: "#d9aa52", borderRadius: "8px" },
            },
          }),
          el = elements.create("payment", { layout: "tabs" });
        stripeRef.current = stripe;
        elementsRef.current = elements;
        elementRef.current = el;
        el.mount(paymentMount.current);
      } catch (e) {
        setPaymentError((e as Error).message);
      }
    })();
    return () => {
      disposed = true;
      elementRef.current?.destroy?.();
      elementRef.current = null;
    };
  }, [payment?.clientSecret, config.data?.publishableKey]);
  if (!data.user)
    return (
      <div className="empty-state">
        <LockKeyhole />
        <h2>Sign in to check out.</h2>
        <p>
          Your order, receipt, entitlements, and refund history are tied to your verified account.
        </p>
        <button className="button gold" onClick={signIn}>
          Log in
        </button>
      </div>
    );
  const c = cart.data;
  function editAddress(next: typeof address) {
    setAddress(next);
    setQuote(null);
    setPayment(null);
    setPaymentError("");
  }
  async function calculate() {
    if ((c?.subtotalMinor ?? 0) > 0 && !supportsPaidMarket(address.country)) {
      setQuote(null);
      setPayment(null);
      setPaymentError(paidMarketMessage);
      return;
    }
    setBusy("quote");
    setPayment(null);
    setPaymentError("");
    try {
      const q = await api<Quote>("/checkout/quote", "POST", {
        territory: address.country,
        billingAddress: address,
        promoCode: promo,
        giftCardCode: gift,
        useStoreCredit: useCredit,
      });
      setQuote(q);
      if (q.priceChanged)
        toast.message("One or more cart prices changed; the updated total is shown here.");
    } catch (e) {
      setQuote(null);
      setPaymentError((e as Error).message);
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  async function startPayment() {
    if (!quote) return;
    setBusy("payment");
    setPaymentError("");
    try {
      const setup = await api<PaymentSetup>("/checkout/payment", "POST", {
        quoteId: quote.id,
        idempotencyKey: crypto.randomUUID(),
        ...(soundsCheckoutReferral() || {}),
      });
      setPayment(setup);
      if (setup.status === "paid" || !setup.clientSecret) {
        location.assign(`/orders?order=${encodeURIComponent(setup.orderId)}`);
      }
    } catch (e) {
      setPaymentError((e as Error).message);
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  async function confirmPayment() {
    if (!stripeRef.current || !elementsRef.current || !payment) return;
    setBusy("confirm");
    setPaymentError("");
    try {
      const result = await stripeRef.current.confirmPayment({
        elements: elementsRef.current,
        confirmParams: {
          ...(quote
            ? {
                payment_method_data: {
                  billing_details: {
                    name: address.name,
                    address: {
                      line1: address.line1,
                      line2: address.line2 || undefined,
                      city: address.city,
                      state: address.state || undefined,
                      postal_code: address.postalCode,
                      country: address.country,
                    },
                  },
                },
              }
            : {}),
          return_url: `${location.origin}/orders?order=${encodeURIComponent(payment.orderId)}`,
        },
        redirect: "if_required",
      });
      if (result.error) {
        setPaymentError(result.error.message || "Payment could not be completed.");
        return;
      }
      const status = result.paymentIntent?.status;
      if (status === "succeeded" || status === "processing" || status === "requires_capture")
        location.assign(`/orders?order=${encodeURIComponent(payment.orderId)}`);
      else setPaymentError("Payment needs another step. Please review your payment details.");
    } catch (e) {
      setPaymentError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  if (cart.isError) return <RequestFailure error={cart.error} retry={() => void cart.refetch()} />;
  if (config.isError)
    return <RequestFailure error={config.error} retry={() => void config.refetch()} />;
  if (cart.isLoading || config.isLoading)
    return (
      <div className="empty-state">
        <Loader2 className="spin" />
        <p>Preparing secure checkout…</p>
      </div>
    );
  if (!c?.items.length && !payment)
    return (
      <div className="empty-state">
        <ShoppingCart />
        <h2>Your cart is empty.</h2>
        <a className="button gold" href="/">
          Browse books
        </a>
      </div>
    );
  return (
    <div className="commerce-page">
      <div className="page-eyebrow">STRIPE SECURE PAYMENT</div>
      <div className="page-heading">
        <div>
          <h1>
            Checkout<span className="gold-text">.</span>
          </h1>
          <p>
            Cove calculates the order; Stripe securely collects the payment method. Card details
            never pass through Cove’s server.
          </p>
        </div>
      </div>
      {!config.data?.stripeReady && (
        <div className="commerce-banner warning">
          <AlertCircle />
          <div>
            <strong>Paid checkout is temporarily unavailable.</strong>
            <p>
              We cannot accept a payment right now. Your cart is saved; you can return later or
              contact support. Free public-domain books remain available.
            </p>
          </div>
        </div>
      )}
      <div className="checkout-layout">
        <section className="checkout-form">
          <div className="checkout-card">
            <span className="small-label">1 · BILLING LOCATION</span>
            <h2>Billing address</h2>
            <p className="muted">
              Stripe Tax uses this address to determine sales tax/VAT/GST where Cove is registered
              to collect it.
            </p>
            <fieldset
              disabled={Boolean(busy)}
              className="form-grid"
              style={{ border: 0, padding: 0, margin: 0 }}
            >
              <label>
                Name
                <input
                  value={address.name}
                  onChange={(e) => editAddress({ ...address, name: e.target.value })}
                  autoComplete="name"
                />
              </label>
              <label>
                Country code
                <input
                  value={address.country}
                  onChange={(e) =>
                    editAddress({ ...address, country: e.target.value.toUpperCase().slice(0, 2) })
                  }
                  maxLength={2}
                  autoComplete="country"
                />
              </label>
              <label className="wide">
                Address
                <input
                  value={address.line1}
                  onChange={(e) => editAddress({ ...address, line1: e.target.value })}
                  autoComplete="address-line1"
                />
              </label>
              <label className="wide">
                Address line 2
                <input
                  value={address.line2}
                  onChange={(e) => editAddress({ ...address, line2: e.target.value })}
                  autoComplete="address-line2"
                />
              </label>
              <label>
                City
                <input
                  value={address.city}
                  onChange={(e) => editAddress({ ...address, city: e.target.value })}
                  autoComplete="address-level2"
                />
              </label>
              <label>
                State / province
                <input
                  value={address.state}
                  onChange={(e) => editAddress({ ...address, state: e.target.value })}
                  autoComplete="address-level1"
                />
              </label>
              <label>
                Postal code
                <input
                  value={address.postalCode}
                  onChange={(e) => editAddress({ ...address, postalCode: e.target.value })}
                  autoComplete="postal-code"
                />
              </label>
            </fieldset>
          </div>
          <div className="checkout-card">
            <span className="small-label">2 · DISCOUNTS & CREDIT</span>
            <div className="checkout-codes">
              <label>
                <Tag size={16} />
                Promo code
                <input
                  value={promo}
                  onChange={(e) => setPromo(e.target.value)}
                  placeholder="Optional"
                />
              </label>
              <label>
                <Gift size={16} />
                Cove gift card
                <input
                  value={gift}
                  onChange={(e) => setGift(e.target.value)}
                  placeholder="FORE-…"
                />
              </label>
            </div>
            <label className="checkout-check">
              <input
                type="checkbox"
                checked={useCredit}
                onChange={(e) => setUseCredit(e.target.checked)}
              />
              <WalletCards size={17} />
              Use available Cove store credit
            </label>
            <button
              className="button outline"
              onClick={calculate}
              disabled={
                busy === "quote" ||
                !address.name ||
                !address.line1 ||
                !address.city ||
                !address.postalCode ||
                address.country.length !== 2
              }
            >
              {busy === "quote" ? <Loader2 className="spin" size={16} /> : <RefreshCcw size={16} />}
              Calculate final total
            </button>
            {paymentError && !payment?.clientSecret && !quote && (
              <p className="payment-error" role="alert">
                {paymentError}
              </p>
            )}
          </div>
          {payment?.clientSecret && (
            <div className="checkout-card payment-card">
              <span className="small-label">3 · PAYMENT</span>
              <h2>Payment method</h2>
              <div ref={paymentMount} className="stripe-payment-element" />
              {paymentError && (
                <div className="payment-error" role="alert">
                  <AlertCircle size={16} />
                  {paymentError}
                </div>
              )}
              <button
                className="button gold wide"
                onClick={confirmPayment}
                disabled={busy === "confirm"}
              >
                {busy === "confirm" ? (
                  <Loader2 className="spin" size={17} />
                ) : (
                  <LockKeyhole size={17} />
                )}
                Pay {money(payment.stripeDueMinor, payment.currency)}
              </button>
              <p className="secure-note">
                <LockKeyhole size={13} />
                Stripe processes payment details. Cove saves your billing address with the order.
              </p>
            </div>
          )}
        </section>
        <aside className="order-summary sticky">
          <span className="small-label">ORDER SUMMARY</span>
          {c?.items.map((i) => (
            <div className="checkout-mini-item" key={String(i.book.productId)}>
              <span>{i.book.title}</span>
              <strong>
                {i.offer ? money(i.offer.amountMinor, i.offer.currency) : "Unavailable"}
              </strong>
            </div>
          ))}
          <div className="summary-divider" />
          <div className="summary-row">
            <span>Subtotal</span>
            <strong>
              {quote
                ? money(quote.subtotalMinor, quote.currency)
                : c?.currency
                  ? money(c.subtotalMinor, c.currency)
                  : "—"}
            </strong>
          </div>
          {quote?.promo && (
            <div className="summary-row savings">
              <span>Promo · {quote.promo.label}</span>
              <strong>−{money(quote.promo.amountMinor, quote.currency)}</strong>
            </div>
          )}
          {quote && (
            <div className="summary-row">
              <span>Tax</span>
              <strong>
                {quote.taxMinor
                  ? money(quote.taxMinor, quote.currency)
                  : quote.taxInclusiveMinor
                    ? `${money(quote.taxInclusiveMinor, quote.currency)} included`
                    : money(0, quote.currency)}
              </strong>
            </div>
          )}
          {quote && quote.giftCardMinor > 0 && (
            <div className="summary-row savings">
              <span>Gift card</span>
              <strong>−{money(quote.giftCardMinor, quote.currency)}</strong>
            </div>
          )}
          {quote && quote.storeCreditMinor > 0 && (
            <div className="summary-row savings">
              <span>Store credit</span>
              <strong>−{money(quote.storeCreditMinor, quote.currency)}</strong>
            </div>
          )}
          {quote && (
            <>
              <div className="summary-divider" />
              <div className="summary-row total">
                <span>Total</span>
                <strong>{money(quote.totalMinor, quote.currency)}</strong>
              </div>
              <div className="summary-row">
                <span>Due through Stripe</span>
                <strong>{money(quote.stripeDueMinor, quote.currency)}</strong>
              </div>
              {!payment && (
                <button
                  className="button gold wide"
                  disabled={
                    busy === "payment" || (!config.data?.stripeReady && quote.stripeDueMinor > 0)
                  }
                  onClick={startPayment}
                >
                  {busy === "payment" ? (
                    <Loader2 className="spin" size={16} />
                  ) : (
                    <CreditCard size={16} />
                  )}{" "}
                  {quote.stripeDueMinor === 0 ? "Place order" : "Continue to payment"}
                </button>
              )}
              {paymentError && !payment?.clientSecret && (
                <p className="payment-error" role="alert">
                  {paymentError}
                </p>
              )}
              <small className="muted">
                Quote expires{" "}
                {new Date(quote.expiresAt).toLocaleTimeString([], {
                  hour: "numeric",
                  minute: "2-digit",
                })}
                . The cart is revalidated when payment starts.
              </small>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

export function OrdersPage() {
  const { data, signIn } = useAccount(),
    orders = useQuery<{ orders: any[] }>({
      queryKey: ["orders", data.user?.id],
      queryFn: () => api("/orders"),
      enabled: !!data.user,
      refetchInterval: ({ state }) =>
        state.data?.orders?.some((o: any) =>
          ["pending_payment", "processing", "authorized"].includes(o.status),
        )
          ? 4000
          : false,
    }),
    [selected, setSelected] = useState<any>(null),
    [busy, setBusy] = useState("");
  useEffect(() => {
    if (typeof location === "undefined" || !data.user) return;
    const id = new URLSearchParams(location.search).get("order");
    if (id)
      api(`/orders/${encodeURIComponent(id)}`)
        .then(setSelected)
        .catch((error: Error) => toast.error(error.message));
  }, [data.user?.id]);
  // Count only a backend-authorized paid receipt observed in this tab.
  // This is client-observed attribution, never a substitute for signed
  // fulfillment reporting or a source of commerce authority.
  useEffect(() => {
    if (selected?.status === "paid" && typeof selected.id === "string")
      reportSoundsConversion("purchase_observed", selected.id);
  }, [selected?.id, selected?.status]);
  if (!data.user)
    return (
      <div className="empty-state">
        <ReceiptText />
        <h2>Order history is private.</h2>
        <button className="button gold" onClick={signIn}>
          Log in
        </button>
      </div>
    );
  if (orders.isLoading)
    return (
      <div className="empty-state">
        <Loader2 className="spin" />
        <p>Loading orders…</p>
      </div>
    );
  if (orders.isError)
    return <RequestFailure error={orders.error} retry={() => void orders.refetch()} />;
  return (
    <div className="commerce-page">
      <div className="page-eyebrow">PURCHASE HISTORY</div>
      <div className="page-heading">
        <div>
          <h1>
            Your orders<span className="gold-text">.</span>
          </h1>
          <p>
            Receipts, invoices, payment status, refunds, and the books delivered to your account.
          </p>
        </div>
      </div>
      <div className="orders-layout">
        <section className="order-list">
          {orders.data?.orders.length ? (
            orders.data.orders.map((o: any) => (
              <button
                className={`order-row ${selected?.id === o.id ? "active" : ""}`}
                key={o.id}
                onClick={async () => {
                  setBusy(o.id);
                  try {
                    setSelected(await api(`/orders/${encodeURIComponent(o.id)}`));
                  } catch (error) {
                    toast.error((error as Error).message);
                  } finally {
                    setBusy("");
                  }
                }}
              >
                <div>
                  <strong>{o.invoiceNumber}</strong>
                  <span>{new Date(o.createdAt).toLocaleDateString()}</span>
                </div>
                <div>
                  <span className={`order-status status-${o.status}`}>
                    {o.status.replaceAll("_", " ")}
                  </span>
                  <strong>{money(o.totalMinor, o.currency)}</strong>
                </div>
                {busy === o.id && <Loader2 className="spin" size={15} />}
              </button>
            ))
          ) : (
            <div className="empty-state compact">
              <ReceiptText />
              <h2>No purchases yet.</h2>
            </div>
          )}
        </section>
        {selected && (
          <aside className="order-detail-panel">
            <div className="order-detail-head">
              <div>
                <span className="small-label">{selected.invoiceNumber}</span>
                <h2>{money(selected.totalMinor, selected.currency)}</h2>
              </div>
              {["paid", "partially_refunded", "refunded", "disputed", "chargeback_lost"].includes(
                selected.status,
              ) && <CheckCircle2 className="gold-text" />}
            </div>
            <span className={`order-status status-${selected.status}`}>
              {selected.status.replaceAll("_", " ")}
            </span>
            <div className="order-detail-items">
              {selected.items?.map((i: any) => (
                <div key={i.id}>
                  <span>{i.title_snapshot}</span>
                  <strong>{money(i.total_minor, selected.currency)}</strong>
                </div>
              ))}
            </div>
            <div className="summary-row">
              <span>Subtotal</span>
              <span>{money(selected.subtotalMinor, selected.currency)}</span>
            </div>
            {selected.promoDiscountMinor > 0 && (
              <div className="summary-row savings">
                <span>Promotion</span>
                <span>−{money(selected.promoDiscountMinor, selected.currency)}</span>
              </div>
            )}
            <div className="summary-row">
              <span>Tax</span>
              <span>{money(selected.taxMinor, selected.currency)}</span>
            </div>
            {selected.refundedMinor > 0 && (
              <div className="summary-row">
                <span>Refunded</span>
                <span>−{money(selected.refundedMinor, selected.currency)}</span>
              </div>
            )}
            <div className="order-detail-actions">
              <a className="button outline" href={`/help?order=${encodeURIComponent(selected.id)}`}>
                Get help with this order
              </a>
              {selected.receiptUrl && (
                <a
                  className="button outline"
                  href={selected.receiptUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ReceiptText size={15} />
                  Stripe receipt
                </a>
              )}
              <a
                className="button outline"
                href={`/api/fore/orders/${encodeURIComponent(selected.id)}/invoice.html`}
                target="_blank"
                rel="noreferrer"
              >
                <ReceiptText size={15} />
                Printable invoice
              </a>
              <button
                className="button outline"
                onClick={async () => {
                  try {
                    const invoice = await api(`/orders/${encodeURIComponent(selected.id)}/invoice`);
                    downloadBlob(
                      new Blob([JSON.stringify(invoice, null, 2)], { type: "application/json" }),
                      `${selected.invoiceNumber}.json`,
                    );
                  } catch (e) {
                    toast.error((e as Error).message);
                  }
                }}
              >
                <FileDown size={15} />
                Invoice data
              </button>
              {["payment_failed", "pending_payment", "processing"].includes(selected.status) && (
                <a
                  className="button gold"
                  href={`/checkout?recover=${encodeURIComponent(selected.id)}`}
                >
                  <CreditCard size={15} />
                  Resume payment
                </a>
              )}
              {["payment_failed", "pending_payment"].includes(selected.status) && (
                <button
                  className="button outline"
                  disabled={busy === "cancel"}
                  onClick={async () => {
                    setBusy("cancel");
                    try {
                      await api(`/orders/${encodeURIComponent(selected.id)}/cancel`, "POST", {});
                      toast.success("Pending order canceled and reserved credit released");
                      await orders.refetch();
                      setSelected(await api(`/orders/${encodeURIComponent(selected.id)}`));
                    } catch (e) {
                      toast.error((e as Error).message);
                    } finally {
                      setBusy("");
                    }
                  }}
                >
                  <Trash2 size={15} />
                  {busy === "cancel" ? "Canceling…" : "Cancel order"}
                </button>
              )}
              {selected.status === "authorized" && (
                <p className="muted small">Payment is authorized and awaiting capture by Cove.</p>
              )}
            </div>
            {selected.refunds?.length > 0 && (
              <div className="refund-history">
                <h3>Refunds</h3>
                {selected.refunds.map((r: any) => (
                  <div key={r.id}>
                    <span>{r.status}</span>
                    <strong>{money(r.amount_minor, r.currency)}</strong>
                  </div>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
