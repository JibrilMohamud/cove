import type { CatalogDB } from "../features/fore/catalog-model.server";

// Observes an existing completed LIVE round trip. This module has no provider
// mutation method and cannot create a payment, capture, refund or entitlement.
export async function inspectExistingLiveCommerce(
  db: CatalogDB,
  key: string | undefined,
  send: typeof fetch = fetch,
) {
  const denied = (reason: string) => ({ verified: false, reason });
  if (!/^(sk|rk)_live_/.test(key || "")) return denied("live_provider_key_unconfigured");
  const rows = await db
    .prepare(
      `SELECT o.id,o.stripe_payment_intent_id pi,o.stripe_charge_id charge,o.stripe_due_minor amount,o.currency,
    (SELECT COUNT(*) FROM commerce_order_items i WHERE i.order_id=o.id) items,
    (SELECT COUNT(*) FROM commerce_order_items i JOIN entitlements e ON e.order_item_id=i.id WHERE i.order_id=o.id AND e.status='revoked') revoked,
    (SELECT COUNT(DISTINCT p.format) FROM commerce_order_items i JOIN products p ON p.id=i.product_id WHERE i.order_id=o.id AND p.format IN ('ebook','audiobook')) formats,
    (SELECT COALESCE(SUM(l.amount_minor),0) FROM commerce_ledger_entries l WHERE l.order_id=o.id) ledger_balance,
    (SELECT COUNT(*) FROM commerce_ledger_entries l WHERE l.order_id=o.id) ledger_rows,
    (SELECT provider_refund_id FROM commerce_refunds r WHERE r.order_id=o.id AND r.status='succeeded' AND r.stripe_amount_minor=o.stripe_due_minor ORDER BY r.succeeded_at DESC LIMIT 1) refund
    FROM commerce_orders o WHERE o.status='refunded' AND o.paid_at IS NOT NULL AND o.stripe_due_minor>0 AND o.refunded_minor>=o.stripe_due_minor AND o.stripe_payment_intent_id IS NOT NULL AND o.stripe_charge_id IS NOT NULL ORDER BY o.updated_at DESC LIMIT 1`,
    )
    .all<{
      id: string;
      pi: string;
      charge: string;
      amount: number;
      currency: string;
      items: number;
      revoked: number;
      formats: number;
      ledger_balance: number;
      ledger_rows: number;
      refund: string | null;
    }>();
  if (!rows.results?.length) return denied("no_completed_live_fulfillment_refund_witness");
  async function get(path: string) {
    if (
      !/^(payment_intents\/pi_[a-zA-Z0-9]+|charges\/ch_[a-zA-Z0-9]+|refunds\/re_[a-zA-Z0-9]+|events\/evt_[a-zA-Z0-9]+)$/.test(
        path,
      )
    )
      throw Error("live_witness_provider_identity");
    const r = await send("https://api.stripe.com/v1/" + path, {
      method: "GET",
      headers: { authorization: "Bearer " + key },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw Error("live_witness_provider_read_failed");
    return r.json() as Promise<Record<string, unknown>>;
  }
  for (const row of rows.results) {
    if (
      !row.refund ||
      row.items < 2 ||
      row.revoked !== row.items ||
      row.formats !== 2 ||
      row.ledger_balance !== 0 ||
      row.ledger_rows < 4
    )
      continue;
    const [pi, charge, refund] = await Promise.all([
      get("payment_intents/" + row.pi),
      get("charges/" + row.charge),
      get("refunds/" + row.refund),
    ]);
    if (
      pi.livemode !== true ||
      pi.status !== "succeeded" ||
      pi.amount_received !== row.amount ||
      pi.currency !== row.currency ||
      pi.latest_charge !== row.charge ||
      charge.livemode !== true ||
      charge.payment_intent !== row.pi ||
      charge.refunded !== true ||
      charge.amount_refunded !== row.amount ||
      refund.status !== "succeeded" ||
      refund.amount !== row.amount ||
      refund.charge !== row.charge
    )
      continue;
    // A provider event must also have been signature-checked and durably
    // processed by Cove. A provider payment alone is not fulfillment proof.
    const events = await db
      .prepare(
        "SELECT provider_event_id id,payload_sha256 sha FROM commerce_webhook_events WHERE livemode=1 AND status='processed' AND event_type='payment_intent.succeeded' ORDER BY received_at DESC LIMIT 10",
      )
      .all<{ id: string; sha: string }>();
    const verifiedEvents = await Promise.all(
      (events.results || [])
        .filter((e) => /^[a-f0-9]{64}$/.test(e.sha))
        .map(async (event) => {
          const upstream = await get("events/" + event.id);
          const object = (upstream.data as { object?: { id?: unknown } } | undefined)?.object;
          return (
            upstream.livemode === true &&
            upstream.type === "payment_intent.succeeded" &&
            object?.id === row.pi
          );
        }),
    );
    if (verifiedEvents.some(Boolean))
      return {
        verified: true,
        formats: ["ebook", "audiobook"],
        ledgerBalanced: true,
        entitlementsRevoked: true,
        providerRefundVerified: true,
        processedLiveWebhookVerified: true,
      };
  }
  return denied("live_round_trip_invariants_unverified");
}
