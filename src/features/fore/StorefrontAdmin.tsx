import { formatMinorCurrency } from "./currency";
import { useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from "react";
import { PublicNoticeEditor } from "./ServiceStatus";
import {
  BarChart3,
  BookOpen,
  Boxes,
  CreditCard,
  FlaskConical,
  Gift,
  Layers3,
  Map,
  Megaphone,
  ReceiptText,
  RefreshCcw,
  Save,
  ShieldCheck,
  Sparkles,
  WalletCards,
} from "lucide-react";
import { toast } from "@/lib/toast";

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

async function adminApi<T>(
  path: string,
  _staffSession: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch("/api/fore" + path, {
    method,
    credentials: "same-origin",
    headers: { ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({ error: "Unreadable response" }));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

type Snapshot = {
  taxonomy: { nodes: any[]; mappings: any[]; manualAssignments: any[]; pages: any[]; audit: any[] };
  merch: {
    campaigns: any[];
    slots: any[];
    collections: any[];
    collectionItems: any[];
    placements: any[];
    experiments: any[];
    analytics: any[];
    experimentAnalytics: any[];
    audit: any[];
  };
  recommendations: {
    activeModel?: any;
    models: any[];
    events24h: number;
    features: number;
    neighbors: number;
    requests24h: number;
    staleFeatureUsers: number;
    deadJobs: number;
    jobs: any[];
    surfaces: any[];
    experiments: any[];
    evaluations: any[];
    scorers: any[];
    modelAudit: any[];
  };
};
const empty: Snapshot = {
  taxonomy: { nodes: [], mappings: [], manualAssignments: [], pages: [], audit: [] },
  merch: {
    campaigns: [],
    slots: [],
    collections: [],
    collectionItems: [],
    placements: [],
    experiments: [],
    analytics: [],
    experimentAnalytics: [],
    audit: [],
  },
  recommendations: {
    models: [],
    events24h: 0,
    features: 0,
    neighbors: 0,
    requests24h: 0,
    staleFeatureUsers: 0,
    deadJobs: 0,
    jobs: [],
    surfaces: [],
    experiments: [],
    evaluations: [],
    scorers: [],
    modelAudit: [],
  },
};

function jsonObject(value: string) {
  try {
    const parsed = JSON.parse(value || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw new Error("Enter a valid JSON object.");
  }
}
function jsonArray(value: string) {
  try {
    const parsed = JSON.parse(value || "[]");
    if (!Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw new Error("Enter a valid JSON array.");
  }
}
function val(e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) {
  return e.target.value;
}

export function StorefrontAdminPage() {
  const [token] = useState("staff-session");
  const [snapshot, setSnapshot] = useState<Snapshot>(empty);
  const [tab, setTab] = useState("campaigns");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    void load("staff-session");
  }, []);
  async function load(nextToken = token) {
    if (!nextToken) return;
    setLoading(true);
    try {
      const [taxonomy, merch, recommendations] = await Promise.all([
        adminApi<any>("/admin/taxonomy", nextToken),
        adminApi<any>("/admin/merchandising", nextToken),
        adminApi<any>("/admin/recommendations/status", nextToken),
      ]);
      setSnapshot({ taxonomy, merch, recommendations });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  if (!snapshot.merch.slots.length) {
    return (
      <div className="staff-console">
        <div className="staff-auth">
          <ShieldCheck size={34} />
          <h1>Storefront operations</h1>
          <p>
            Sign in with an authorized Cove staff account. Access is enforced by role permissions
            and MFA; shared operator bearer tokens are not accepted.
          </p>
          <button className="button gold" disabled={loading} onClick={() => load("staff-session")}>
            {loading ? "Checking access…" : "Retry staff session"}
          </button>
        </div>
      </div>
    );
  }
  const tabs = [
    ["campaigns", "Campaigns", Megaphone],
    ["placements", "Placements", Layers3],
    ["collections", "Collections", Boxes],
    ["experiments", "Experiments", FlaskConical],
    ["recommendations", "Recommendations", Sparkles],
    ["commerce", "Commerce", CreditCard],
    ["localization", "Global storefronts", Map],
    ["operations", "Reliability", ShieldCheck],
    ["security", "Security", ShieldCheck],
    ["previews", "Preview policies", BookOpen],
    ["taxonomy", "Taxonomy", Map],
    ["pages", "Landing pages", Map],
    ["analytics", "Analytics", BarChart3],
  ] as const;
  return (
    <div className="staff-console">
      <header className="staff-header">
        <div>
          <span className="small-label">FORE OPERATIONS</span>
          <h1>Storefront CMS</h1>
          <p>
            Editorial merchandising, retail taxonomy, campaign targeting, experiments, and landing
            pages.
          </p>
        </div>
        <button className="button outline" onClick={() => load()} disabled={loading}>
          <RefreshCcw size={15} />
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </header>
      <nav className="staff-tabs">
        {tabs.map(([id, label, Icon]) => (
          <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            <Icon size={15} />
            {label}
          </button>
        ))}
      </nav>
      {tab === "campaigns" && (
        <Campaigns token={token} rows={snapshot.merch.campaigns} reload={load} />
      )}
      {tab === "placements" && <Placements token={token} data={snapshot.merch} reload={load} />}
      {tab === "collections" && (
        <Collections
          token={token}
          rows={snapshot.merch.collections}
          data={snapshot.merch}
          reload={load}
        />
      )}
      {tab === "experiments" && (
        <Experiments token={token} rows={snapshot.merch.experiments} reload={load} />
      )}
      {tab === "recommendations" && (
        <Recommendations token={token} data={snapshot.recommendations} reload={load} />
      )}
      {tab === "commerce" && <CommerceOperations storefrontToken={token} />}
      {tab === "localization" && <LocalizationOperations token={token} />}
      {tab === "operations" && <ReliabilityOperations token={token} />}
      {tab === "security" && <SecurityOperations token={token} />}
      {tab === "previews" && <PreviewPolicies token={token} />}
      {tab === "taxonomy" && <Taxonomy token={token} data={snapshot.taxonomy} reload={load} />}
      {tab === "pages" && <Pages token={token} rows={snapshot.taxonomy.pages} reload={load} />}
      {tab === "analytics" && <Analytics data={snapshot} />}
    </div>
  );
}

function LocalizationOperations({ token }: { token: string }) {
  const [data, setData] = useState<any | null>(null),
    [busy, setBusy] = useState("");
  const [market, setMarket] = useState<any>({
    countryCode: "US",
    displayName: "United States",
    defaultLocale: "en-US",
    defaultCurrency: "USD",
    taxInclusive: false,
    status: "active",
    recommendationRegion: "north-america",
    merchandisingRegion: "north-america",
    checkoutEnabled: true,
  });
  const [bundle, setBundle] = useState<any>({
    locale: "es-ES",
    version: 2,
    activate: false,
    messages: '{"nav.bookstore":"Librería"}',
  });
  async function load() {
    setBusy("load");
    try {
      setData(await adminApi<any>("/admin/localization/status", token));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  useEffect(() => {
    void load();
  }, [token]);
  async function saveMarket() {
    setBusy("market");
    try {
      await adminApi("/admin/localization/market", token, "POST", market);
      toast.success("Storefront market saved");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  async function saveBundle() {
    setBusy("bundle");
    try {
      await adminApi("/admin/localization/translations", token, "POST", {
        ...bundle,
        version: Number(bundle.version),
        messages: jsonObject(bundle.messages),
      });
      toast.success("Translation bundle saved");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  if (!data)
    return (
      <div className="staff-auth">
        <Map size={34} />
        <h2>Global storefronts</h2>
        <p>This view requires localization staff permissions and MFA.</p>
        <button className="button outline" onClick={load} disabled={!!busy}>
          Retry
        </button>
      </div>
    );
  return (
    <div className="staff-section">
      <div className="staff-section-head">
        <div>
          <span className="small-label">COUNTRY · LOCALE · CURRENCY · RIGHTS</span>
          <h2>Global storefront operations</h2>
          <p>
            Storefront preferences localize presentation; legal rights remain resolved from the
            verified/network market so a locale selector cannot bypass territorial licensing.
          </p>
        </div>
        <button className="button outline" onClick={load} disabled={!!busy}>
          <RefreshCcw size={15} />
          Refresh
        </button>
      </div>
      <div className="staff-stats">
        <Metric
          label="Active markets"
          value={(data.markets || []).filter((x: any) => x.market_status === "active").length}
        />
        <Metric label="Locales" value={(data.locales || []).length} />
        <Metric label="Translation bundles" value={(data.bundles || []).length} />
        <Metric label="Payment method rows" value={(data.paymentMethods || []).length} />
      </div>
      <div className="staff-grid two-col">
        <FormCard title="Market policy">
          <Two>
            <Field label="Country">
              <input
                maxLength={2}
                value={market.countryCode}
                onChange={(e) => setMarket({ ...market, countryCode: val(e).toUpperCase() })}
              />
            </Field>
            <Field label="Display name">
              <input
                value={market.displayName}
                onChange={(e) => setMarket({ ...market, displayName: val(e) })}
              />
            </Field>
          </Two>
          <Two>
            <Field label="Default locale">
              <input
                value={market.defaultLocale}
                onChange={(e) => setMarket({ ...market, defaultLocale: val(e) })}
              />
            </Field>
            <Field label="Default currency">
              <input
                maxLength={3}
                value={market.defaultCurrency}
                onChange={(e) => setMarket({ ...market, defaultCurrency: val(e).toUpperCase() })}
              />
            </Field>
          </Two>
          <Two>
            <Field label="Recommendation region">
              <input
                value={market.recommendationRegion}
                onChange={(e) => setMarket({ ...market, recommendationRegion: val(e) })}
              />
            </Field>
            <Field label="Merchandising region">
              <input
                value={market.merchandisingRegion}
                onChange={(e) => setMarket({ ...market, merchandisingRegion: val(e) })}
              />
            </Field>
          </Two>
          <label className="staff-check">
            <input
              type="checkbox"
              checked={market.taxInclusive}
              onChange={(e) => setMarket({ ...market, taxInclusive: e.target.checked })}
            />
            Display tax-inclusive prices
          </label>
          <label className="staff-check">
            <input
              type="checkbox"
              checked={market.checkoutEnabled}
              onChange={(e) => setMarket({ ...market, checkoutEnabled: e.target.checked })}
            />
            Checkout enabled
          </label>
          <button className="button gold" onClick={saveMarket} disabled={!!busy}>
            <Save size={15} />
            Save market
          </button>
        </FormCard>
        <FormCard title="Versioned UI translation bundle">
          <Two>
            <Field label="Locale">
              <input
                value={bundle.locale}
                onChange={(e) => setBundle({ ...bundle, locale: val(e) })}
              />
            </Field>
            <Field label="Version">
              <input
                type="number"
                min="1"
                value={bundle.version}
                onChange={(e) => setBundle({ ...bundle, version: val(e) })}
              />
            </Field>
          </Two>
          <label className="staff-check">
            <input
              type="checkbox"
              checked={bundle.activate}
              onChange={(e) => setBundle({ ...bundle, activate: e.target.checked })}
            />
            Activate after coverage validation
          </label>
          <Field label="Messages JSON">
            <textarea
              rows={9}
              value={bundle.messages}
              onChange={(e) => setBundle({ ...bundle, messages: val(e) })}
            />
          </Field>
          <small className="staff-help">
            Activation is blocked when required source-language keys do not meet the configured
            coverage threshold. Locale direction comes from the locale record and supports RTL.
          </small>
          <button className="button gold" onClick={saveBundle} disabled={!!busy}>
            <Save size={15} />
            Save bundle
          </button>
        </FormCard>
      </div>
      <h3 className="staff-audit-title">Markets</h3>
      <div className="staff-table">
        {(data.markets || []).map((r: any) => (
          <button
            className="staff-row"
            key={r.country_code}
            onClick={() =>
              setMarket({
                countryCode: r.country_code,
                displayName: r.display_name,
                defaultLocale: r.default_locale,
                defaultCurrency: r.default_currency,
                taxInclusive: !!r.tax_inclusive_default,
                status: r.market_status,
                recommendationRegion: r.recommendation_region,
                merchandisingRegion: r.merchandising_region,
                checkoutEnabled: !!r.checkout_enabled,
              })
            }
          >
            <div>
              <strong>
                {r.display_name} · {r.country_code}
              </strong>
              <small>
                {r.default_locale} · {r.default_currency} ·{" "}
                {r.tax_inclusive_default ? "tax inclusive" : "tax exclusive"}
              </small>
            </div>
            <span>{r.recommendation_region}</span>
            <span>{r.market_status}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ReliabilityOperations({ token }: { token: string }) {
  const [data, setData] = useState<any | null>(null),
    [services, setServices] = useState<any | null>(null),
    [busy, setBusy] = useState("");
  async function load() {
    setBusy("load");
    try {
      const [ops, svc] = await Promise.all([
        adminApi<any>("/admin/operations/status", token),
        adminApi<any>("/admin/service-principals", token).catch(() => null),
      ]);
      setData(ops);
      setServices(svc);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  useEffect(() => {
    void load();
  }, [token]);
  async function run(label: string, path: string, body: any = {}) {
    setBusy(label);
    try {
      await adminApi(path, token, "POST", body);
      toast.success(`${label} complete`);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  if (!data)
    return (
      <div className="staff-auth">
        <ShieldCheck size={34} />
        <h2>Production reliability</h2>
        <p>This view requires operations staff permissions and MFA.</p>
        <button className="button outline" onClick={load} disabled={!!busy}>
          Retry
        </button>
      </div>
    );
  const open = (data.incidents || []).filter((x: any) => x.status !== "resolved"),
    failedSynthetic = (data.synthetics || []).filter((x: any) => x.status && x.status !== "passed");
  return (
    <div className="staff-section">
      <PublicNoticeEditor />
      <div className="staff-section-head">
        <div>
          <span className="small-label">SLO · QUEUES · RECOVERY · DEPLOYMENTS</span>
          <h2>Production reliability</h2>
          <p>
            Live operational evidence for request health, dependencies, queues, dead letters,
            backup/restore verification, synthetics, capacity and deployments.
          </p>
        </div>
        <div className="staff-actions">
          <button
            className="button outline"
            onClick={() => run("Health checks", "/admin/operations/check")}
            disabled={!!busy}
          >
            Run probes
          </button>
          <button
            className="button outline"
            onClick={() => run("SLO refresh", "/admin/operations/slo")}
            disabled={!!busy}
          >
            Refresh SLOs
          </button>
          <button
            className="button gold"
            onClick={() => run("Synthetics", "/admin/operations/synthetic")}
            disabled={!!busy}
          >
            Run synthetics
          </button>
        </div>
      </div>
      <div className="staff-stats">
        <Metric label="Requests / 60m" value={data.http?.total || 0} />
        <Metric label="p95" value={`${data.http?.p95Ms || 0} ms`} />
        <Metric label="5xx rate" value={`${((data.http?.errorRateBps || 0) / 100).toFixed(2)}%`} />
        <Metric label="Open incidents" value={open.length} />
      </div>
      <h3 className="staff-audit-title">Dependencies</h3>
      <div className="staff-table">
        {(data.dependencyChecks || []).map((r: any) => (
          <div className="staff-row" key={r.check_key}>
            <div>
              <strong>{r.check_key}</strong>
              <small>
                {r.dependency_type} · checked {r.checked_at}
              </small>
            </div>
            <span>{r.latency_ms != null ? `${r.latency_ms} ms` : "—"}</span>
            <span>{r.status}</span>
          </div>
        ))}
      </div>
      <h3 className="staff-audit-title">SLOs</h3>
      <div className="staff-table">
        {(data.slos || []).map((r: any) => (
          <div className="staff-row" key={r.slo_key}>
            <div>
              <strong>{r.slo_key}</strong>
              <small>{r.description}</small>
            </div>
            <span>
              {r.achieved_bps != null
                ? `${(Number(r.achieved_bps) / 100).toFixed(2)}%`
                : "not measured"}
            </span>
            <span>target {(Number(r.target_bps) / 100).toFixed(2)}%</span>
          </div>
        ))}
      </div>
      <h3 className="staff-audit-title">Incidents</h3>
      <div className="staff-table">
        {!open.length && (
          <div className="staff-row">
            <div>
              <strong>No active incidents</strong>
              <small>
                Automated checks will reopen deduplicated incidents when a condition recurs.
              </small>
            </div>
          </div>
        )}
        {open.map((r: any) => (
          <div className="staff-row" key={r.id}>
            <div>
              <strong>
                {r.severity.toUpperCase()} · {r.title}
              </strong>
              <small>
                {r.summary} · {r.opened_at}
              </small>
            </div>
            <button
              className="button outline"
              onClick={() =>
                run("Acknowledge", "/admin/operations/incident", {
                  incidentId: r.id,
                  status: "acknowledged",
                })
              }
            >
              Acknowledge
            </button>
            <button
              className="button outline"
              onClick={() =>
                run("Resolve", "/admin/operations/incident", {
                  incidentId: r.id,
                  status: "resolved",
                })
              }
            >
              Resolve
            </button>
          </div>
        ))}
      </div>
      <h3 className="staff-audit-title">Queues & dead letters</h3>
      <div className="staff-table">
        {(data.queues || []).map((r: any) => (
          <div className="staff-row" key={r.queue_key}>
            <div>
              <strong>{r.name}</strong>
              <small>
                {r.owner_team} · max {r.max_attempts} attempts
              </small>
            </div>
            <span>
              {Number(r.queued_count || 0)} queued / {Number(r.leased_count || 0)} leased
            </span>
            <span>{Number(r.dead_count || 0)} dead</span>
          </div>
        ))}
        {(data.deadLetters || []).slice(0, 20).map((r: any) => (
          <div className="staff-row" key={r.id}>
            <div>
              <strong>
                DLQ · {r.queue_key}/{r.job_type}
              </strong>
              <small>{r.last_error}</small>
            </div>
            <span>{r.attempts} attempts</span>
            <button
              className="button outline"
              onClick={() =>
                run("DLQ replay", "/admin/operations/dlq/replay", { deadLetterId: r.id })
              }
            >
              Replay
            </button>
          </div>
        ))}
      </div>
      <h3 className="staff-audit-title">Recovery & deployment evidence</h3>
      <div className="staff-table">
        <div className="staff-row">
          <div>
            <strong>Verified backups</strong>
            <small>RPO evidence comes from provider backup registrations, not a checkbox.</small>
          </div>
          <span>{(data.backups || []).filter((x: any) => x.status === "verified").length}</span>
          <span>{data.backups?.[0]?.snapshot_at || "none"}</span>
        </div>
        <div className="staff-row">
          <div>
            <strong>Restore drills</strong>
            <small>A passing drill requires integrity + application probes.</small>
          </div>
          <span>
            {(data.restoreDrills || []).filter((x: any) => x.status === "passed").length} passed
          </span>
          <span>{data.restoreDrills?.[0]?.started_at || "none"}</span>
        </div>
        <div className="staff-row">
          <div>
            <strong>Synthetic failures</strong>
            <small>Storefront/search/checkout rights+price path.</small>
          </div>
          <span>{failedSynthetic.length}</span>
          <span>{data.synthetics?.[0]?.started_at || "—"}</span>
        </div>
      </div>
      {services && (
        <>
          <h3 className="staff-audit-title">Machine identities</h3>
          <div className="staff-table">
            {(services.principals || []).map((r: any) => (
              <div className="staff-row" key={r.id}>
                <div>
                  <strong>{r.name}</strong>
                  <small>
                    {r.owner_team} · {r.environment}
                  </small>
                </div>
                <span>{r.scopes || r.scope_list || "scoped"}</span>
                <span>{r.status}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function CommerceOperations({ storefrontToken }: { storefrontToken: string }) {
  const [financeToken, setFinanceToken] = useState("staff-session");
  const [data, setData] = useState<any | null>(null),
    [busy, setBusy] = useState(""),
    [issuedCard, setIssuedCard] = useState<any | null>(null);
  const [promo, setPromo] = useState<any>({
    code: "",
    kind: "percent",
    value: 10,
    currency: "USD",
    minimumSubtotalMinor: 0,
    maxRedemptions: "",
    maxPerUser: 1,
    active: true,
  });
  const [gift, setGift] = useState<any>({ currency: "USD", amountMinor: 2500, expiresAt: "" });
  const [credit, setCredit] = useState<any>({
    userId: "",
    currency: "USD",
    amountMinor: 1000,
    reference: "customer service adjustment",
  });
  const [refund, setRefund] = useState<any>({
    orderId: "",
    amountMinor: "",
    reason: "requested_by_customer",
  });
  const [capture, setCapture] = useState("");
  const [fx, setFx] = useState<any>({
    baseCurrency: "USD",
    quoteCurrency: "EUR",
    rate: 0.92,
    source: "operator",
  });
  const [priceSchedule, setPriceSchedule] = useState<any>({
    offerId: "",
    currency: "USD",
    amountMinor: 999,
    territory: "US",
    priceKind: "list",
    source: "publisher",
    reason: "",
    startsAt: "",
    endsAt: "",
  });
  const [party, setParty] = useState<any>({
    type: "publisher",
    displayName: "",
    publisherId: "",
    contributorId: "",
    taxCountry: "US",
    withholdingBps: 0,
    payoutCurrency: "USD",
  });
  const [contract, setContract] = useState<any>({
    name: "",
    publisherId: "",
    productId: "",
    editionId: "",
    territory: "US",
    format: "ebook",
    effectiveFrom: new Date().toISOString(),
    basis: "net_revenue",
    foreCommissionBps: 3000,
    paymentTermsDays: 60,
    reserveBps: 0,
    splits: "[]",
  });
  const [payout, setPayout] = useState<any>({ currency: "USD", periodStart: "", periodEnd: "" });
  const [settlement, setSettlement] = useState<any>({
    batchId: "",
    payoutItemId: "",
    externalPayoutId: "",
  });
  const monthStart = useMemo(() => {
      const d = new Date();
      return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString().slice(0, 10);
    }, []),
    today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [range, setRange] = useState({ from: monthStart, to: today });
  useEffect(() => {
    setFinanceToken("staff-session");
  }, [storefrontToken]);
  const token = financeToken || storefrontToken;
  async function load(next = token) {
    if (!next) return;
    setBusy("load");
    try {
      const result = await adminApi<any>("/admin/commerce/status", next);
      setData(result);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  useEffect(() => {
    if (financeToken) void load(financeToken);
  }, [financeToken]);
  async function act(label: string, path: string, body: any) {
    setBusy(label);
    try {
      const result = await adminApi<any>(path, token, "POST", body);
      toast.success(`${label} complete`);
      await load();
      return result;
    } catch (e) {
      toast.error((e as Error).message);
      throw e;
    } finally {
      setBusy("");
    }
  }
  async function exportAccounting() {
    setBusy("export");
    try {
      const from = new Date(`${range.from}T00:00:00Z`).toISOString(),
        to = new Date(new Date(`${range.to}T00:00:00Z`).getTime() + 86400000).toISOString();
      const response = await fetch(
        `/api/fore/admin/commerce/accounting.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        { credentials: "same-origin" },
      );
      if (!response.ok) {
        const x = await response.json().catch(() => ({}));
        throw new Error(x.error || "Accounting export failed");
      }
      const blob = await response.blob(),
        url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = `fore-accounting-${range.from}-${range.to}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  if (!data)
    return (
      <div className="staff-auth">
        <CreditCard size={34} />
        <h2>Commerce & finance</h2>
        <p>
          This panel requires an authorized finance staff role and MFA. Shared finance bearer tokens
          are disabled.
        </p>
        <button
          className="button gold"
          disabled={busy === "load"}
          onClick={() => load("staff-session")}
        >
          {busy === "load" ? "Checking access…" : "Retry staff session"}
        </button>
      </div>
    );
  return (
    <div className="staff-section">
      <div className="staff-section-head">
        <div>
          <span className="small-label">PAYMENTS · TAX · LEDGER</span>
          <h2>Commerce operations</h2>
          <p>
            Refunds, manual captures, promotions, gift/store credit, reconciliation, disputes, and
            accounting exports. Raw Stripe secrets never appear here.
          </p>
        </div>
        <button className="button outline" onClick={() => load()} disabled={!!busy}>
          <RefreshCcw size={15} />
          Refresh
        </button>
      </div>
      <RightsPanel
        token={token}
        data={data.rights || { grants: [], parties: [], decisions: [], grantAudit: [] }}
        reload={load}
      />
      <div className="staff-dashboard-grid">
        <FormCard title="Promotion">
          <Field label="Code">
            <input
              value={promo.code}
              onChange={(e) => setPromo({ ...promo, code: val(e).toUpperCase() })}
            />
          </Field>
          <Two>
            <Field label="Type">
              <select value={promo.kind} onChange={(e) => setPromo({ ...promo, kind: val(e) })}>
                <option value="percent">percent</option>
                <option value="amount">amount (minor units)</option>
              </select>
            </Field>
            <Field label="Value">
              <input
                type="number"
                min="1"
                value={promo.value}
                onChange={(e) => setPromo({ ...promo, value: Number(val(e)) })}
              />
            </Field>
          </Two>
          <Two>
            <Field label="Currency">
              <input
                value={promo.currency}
                maxLength={3}
                onChange={(e) => setPromo({ ...promo, currency: val(e).toUpperCase() })}
              />
            </Field>
            <Field label="Minimum subtotal (minor)">
              <input
                type="number"
                value={promo.minimumSubtotalMinor}
                onChange={(e) => setPromo({ ...promo, minimumSubtotalMinor: Number(val(e)) })}
              />
            </Field>
          </Two>
          <Two>
            <Field label="Max redemptions">
              <input
                type="number"
                value={promo.maxRedemptions}
                onChange={(e) => setPromo({ ...promo, maxRedemptions: val(e) })}
                placeholder="Unlimited"
              />
            </Field>
            <Field label="Max / customer">
              <input
                type="number"
                min="1"
                value={promo.maxPerUser}
                onChange={(e) => setPromo({ ...promo, maxPerUser: Number(val(e)) })}
              />
            </Field>
          </Two>
          <button
            className="button gold"
            disabled={!promo.code || !!busy}
            onClick={() =>
              act("Promotion", "/admin/commerce/promo", {
                ...promo,
                currency: promo.currency || null,
                maxRedemptions: promo.maxRedemptions ? Number(promo.maxRedemptions) : null,
              })
            }
          >
            <Save size={15} />
            Save promotion
          </button>
        </FormCard>
        <FormCard title="Issue gift card">
          <Two>
            <Field label="Currency">
              <input
                value={gift.currency}
                maxLength={3}
                onChange={(e) => setGift({ ...gift, currency: val(e).toUpperCase() })}
              />
            </Field>
            <Field label="Amount (minor units)">
              <input
                type="number"
                min="1"
                value={gift.amountMinor}
                onChange={(e) => setGift({ ...gift, amountMinor: Number(val(e)) })}
              />
            </Field>
          </Two>
          <Field label="Expires at (optional)">
            <input
              type="datetime-local"
              value={gift.expiresAt}
              onChange={(e) => setGift({ ...gift, expiresAt: val(e) })}
            />
          </Field>
          <button
            className="button gold"
            disabled={!!busy}
            onClick={async () => {
              const r = await act("Gift card", "/admin/commerce/gift-card", {
                ...gift,
                expiresAt: gift.expiresAt ? new Date(gift.expiresAt).toISOString() : null,
              });
              setIssuedCard(r);
            }}
          >
            <Gift size={15} />
            Issue gift card
          </button>
          {issuedCard && (
            <div className="staff-callout">
              <strong>Copy now — shown only in this response</strong>
              <code>{issuedCard.code}</code>
              <span>{formatMinorCurrency(issuedCard.balanceMinor, issuedCard.currency)}</span>
            </div>
          )}
        </FormCard>
        <FormCard title="Store credit">
          <Field label="User ID">
            <input
              value={credit.userId}
              onChange={(e) => setCredit({ ...credit, userId: val(e) })}
            />
          </Field>
          <Two>
            <Field label="Currency">
              <input
                value={credit.currency}
                maxLength={3}
                onChange={(e) => setCredit({ ...credit, currency: val(e).toUpperCase() })}
              />
            </Field>
            <Field label="Adjustment (minor units)">
              <input
                type="number"
                value={credit.amountMinor}
                onChange={(e) => setCredit({ ...credit, amountMinor: Number(val(e)) })}
              />
            </Field>
          </Two>
          <Field label="Reason">
            <input
              value={credit.reference}
              onChange={(e) => setCredit({ ...credit, reference: val(e) })}
            />
          </Field>
          <button
            className="button gold"
            disabled={!credit.userId || !credit.amountMinor || !!busy}
            onClick={() => act("Store credit", "/admin/commerce/store-credit", credit)}
          >
            <WalletCards size={15} />
            Apply adjustment
          </button>
        </FormCard>
        <FormCard title="Refund order">
          <Field label="Order ID">
            <input
              value={refund.orderId}
              onChange={(e) => setRefund({ ...refund, orderId: val(e) })}
            />
          </Field>
          <Two>
            <Field label="Amount (minor units; blank = remaining total)">
              <input
                type="number"
                value={refund.amountMinor}
                onChange={(e) => setRefund({ ...refund, amountMinor: val(e) })}
              />
            </Field>
            <Field label="Reason">
              <select
                value={refund.reason}
                onChange={(e) => setRefund({ ...refund, reason: val(e) })}
              >
                <option>requested_by_customer</option>
                <option>duplicate</option>
                <option>fraudulent</option>
              </select>
            </Field>
          </Two>
          <button
            className="button gold"
            disabled={!refund.orderId || !!busy}
            onClick={() =>
              act("Refund", "/admin/commerce/refund", {
                orderId: refund.orderId,
                amountMinor: refund.amountMinor ? Number(refund.amountMinor) : undefined,
                reason: refund.reason,
                idempotencyKey: `admin-refund-${crypto.randomUUID()}`,
              })
            }
          >
            <ReceiptText size={15} />
            Create refund
          </button>
          <small className="staff-help">
            Cove returns each portion to its original tender (Stripe, gift card, and/or store
            credit) and reverses Stripe Tax.
          </small>
        </FormCard>
        <FormCard title="Manual authorization capture">
          <Field label="Order ID">
            <input value={capture} onChange={(e) => setCapture(val(e))} />
          </Field>
          <button
            className="button gold"
            disabled={!capture || !!busy}
            onClick={() => act("Capture", "/admin/commerce/capture", { orderId: capture })}
          >
            <CreditCard size={15} />
            Capture authorized payment
          </button>
          <small className="staff-help">
            Only applies when STRIPE_CAPTURE_METHOD=manual and the PaymentIntent is in
            requires_capture.
          </small>
        </FormCard>
        <FormCard title="Reconciliation & export">
          <button
            className="button outline"
            disabled={!!busy}
            onClick={() => act("Reconciliation", "/admin/commerce/reconcile", { limit: 250 })}
          >
            <RefreshCcw size={15} />
            Reconcile latest 250 Stripe orders
          </button>
          <Two>
            <Field label="From">
              <input
                type="date"
                value={range.from}
                onChange={(e) => setRange({ ...range, from: val(e) })}
              />
            </Field>
            <Field label="Through">
              <input
                type="date"
                value={range.to}
                onChange={(e) => setRange({ ...range, to: val(e) })}
              />
            </Field>
          </Two>
          <button className="button gold" disabled={!!busy} onClick={exportAccounting}>
            <ReceiptText size={15} />
            Download accounting CSV
          </button>
        </FormCard>
      </div>
      <AdminSplit
        title="Recent orders"
        help="Risk values come from Stripe Radar's charge outcome when available. Reconciliation compares Cove's state with Stripe and records repair actions."
      >
        <div className="staff-list">
          {(data.orders || []).map((o: any) => (
            <div className="staff-list-row" key={o.id}>
              <strong>
                {o.invoice_number} · {o.status}
              </strong>
              <small>
                {o.id} · {formatMinorCurrency(o.total_minor, o.currency)} · refunded{" "}
                {formatMinorCurrency(o.refunded_minor, o.currency)}
                {o.risk_level
                  ? ` · risk ${o.risk_level}${o.risk_score != null ? ` (${o.risk_score})` : ""}`
                  : ""}
              </small>
            </div>
          ))}
        </div>
        <div className="staff-list">
          {(data.refunds || []).slice(0, 20).map((r: any) => (
            <div className="staff-list-row" key={r.id}>
              <strong>
                Refund · {r.status} · {formatMinorCurrency(r.amount_minor, r.currency)}
              </strong>
              <small>
                {r.order_id} · Stripe{" "}
                {formatMinorCurrency(Number(r.stripe_amount_minor), r.currency || "USD")} · credit{" "}
                {formatMinorCurrency(Number(r.store_credit_amount_minor), r.currency || "USD")} ·
                gift {formatMinorCurrency(Number(r.gift_card_amount_minor), r.currency || "USD")}
              </small>
            </div>
          ))}
        </div>
      </AdminSplit>
      <div className="staff-dashboard-grid">
        <FormCard title="FX rate">
          <Two>
            <Field label="Base">
              <input
                value={fx.baseCurrency}
                maxLength={3}
                onChange={(e) => setFx({ ...fx, baseCurrency: val(e).toUpperCase() })}
              />
            </Field>
            <Field label="Quote">
              <input
                value={fx.quoteCurrency}
                maxLength={3}
                onChange={(e) => setFx({ ...fx, quoteCurrency: val(e).toUpperCase() })}
              />
            </Field>
          </Two>
          <Field label="Rate">
            <input
              type="number"
              step="0.000001"
              value={fx.rate}
              onChange={(e) => setFx({ ...fx, rate: Number(val(e)) })}
            />
          </Field>
          <button
            className="button gold"
            disabled={!fx.rate || !!busy}
            onClick={() => act("FX rate", "/admin/commerce/fx-rate", fx)}
          >
            Save FX rate
          </button>
        </FormCard>
        <FormCard title="Scheduled price">
          <Field label="Offer ID">
            <input
              value={priceSchedule.offerId}
              onChange={(e) => setPriceSchedule({ ...priceSchedule, offerId: val(e) })}
            />
          </Field>
          <Two>
            <Field label="Currency">
              <input
                value={priceSchedule.currency}
                maxLength={3}
                onChange={(e) =>
                  setPriceSchedule({ ...priceSchedule, currency: val(e).toUpperCase() })
                }
              />
            </Field>
            <Field label="Amount (minor)">
              <input
                type="number"
                min="0"
                value={priceSchedule.amountMinor}
                onChange={(e) =>
                  setPriceSchedule({ ...priceSchedule, amountMinor: Number(val(e)) })
                }
              />
            </Field>
          </Two>
          <Two>
            <Field label="Territory">
              <input
                value={priceSchedule.territory}
                maxLength={2}
                onChange={(e) =>
                  setPriceSchedule({ ...priceSchedule, territory: val(e).toUpperCase() })
                }
              />
            </Field>
            <Field label="Kind">
              <select
                value={priceSchedule.priceKind}
                onChange={(e) => setPriceSchedule({ ...priceSchedule, priceKind: val(e) })}
              >
                <option>list</option>
                <option>sale</option>
                <option>preorder</option>
                <option>introductory</option>
              </select>
            </Field>
          </Two>
          <Two>
            <Field label="Starts">
              <input
                type="datetime-local"
                value={priceSchedule.startsAt}
                onChange={(e) => setPriceSchedule({ ...priceSchedule, startsAt: val(e) })}
              />
            </Field>
            <Field label="Ends">
              <input
                type="datetime-local"
                value={priceSchedule.endsAt}
                onChange={(e) => setPriceSchedule({ ...priceSchedule, endsAt: val(e) })}
              />
            </Field>
          </Two>
          <button
            className="button gold"
            disabled={!priceSchedule.offerId || !priceSchedule.startsAt || !!busy}
            onClick={() =>
              act("Price schedule", "/admin/commerce/price-schedule", {
                ...priceSchedule,
                startsAt: new Date(priceSchedule.startsAt).toISOString(),
                endsAt: priceSchedule.endsAt ? new Date(priceSchedule.endsAt).toISOString() : null,
                territory: priceSchedule.territory || null,
              })
            }
          >
            Schedule price
          </button>
        </FormCard>
        <FormCard title="Royalty party">
          <Two>
            <Field label="Type">
              <select value={party.type} onChange={(e) => setParty({ ...party, type: val(e) })}>
                <option>publisher</option>
                <option>author</option>
                <option>agent</option>
                <option>narrator</option>
                <option>distributor</option>
                <option>other</option>
              </select>
            </Field>
            <Field label="Display name">
              <input
                value={party.displayName}
                onChange={(e) => setParty({ ...party, displayName: val(e) })}
              />
            </Field>
          </Two>
          <Two>
            <Field label="Withholding (bps)">
              <input
                type="number"
                min="0"
                max="10000"
                value={party.withholdingBps}
                onChange={(e) => setParty({ ...party, withholdingBps: Number(val(e)) })}
              />
            </Field>
            <Field label="Payout currency">
              <input
                value={party.payoutCurrency}
                maxLength={3}
                onChange={(e) => setParty({ ...party, payoutCurrency: val(e).toUpperCase() })}
              />
            </Field>
          </Two>
          <button
            className="button gold"
            disabled={!party.displayName || !!busy}
            onClick={() =>
              act("Finance party", "/admin/commerce/finance-party", {
                ...party,
                publisherId: party.publisherId || null,
                contributorId: party.contributorId || null,
                taxCountry: party.taxCountry || null,
              })
            }
          >
            Create party
          </button>
        </FormCard>
        <FormCard title="Royalty contract">
          <Field label="Name">
            <input
              value={contract.name}
              onChange={(e) => setContract({ ...contract, name: val(e) })}
            />
          </Field>
          <Two>
            <Field label="Product ID (optional)">
              <input
                value={contract.productId}
                onChange={(e) => setContract({ ...contract, productId: val(e) })}
              />
            </Field>
            <Field label="Edition ID (fallback)">
              <input
                value={contract.editionId}
                onChange={(e) => setContract({ ...contract, editionId: val(e) })}
              />
            </Field>
          </Two>
          <Two>
            <Field label="Cove commission (bps)">
              <input
                type="number"
                min="0"
                max="10000"
                value={contract.foreCommissionBps}
                onChange={(e) => setContract({ ...contract, foreCommissionBps: Number(val(e)) })}
              />
            </Field>
            <Field label="Reserve (bps)">
              <input
                type="number"
                min="0"
                max="10000"
                value={contract.reserveBps}
                onChange={(e) => setContract({ ...contract, reserveBps: Number(val(e)) })}
              />
            </Field>
          </Two>
          <Field label="Splits JSON">
            <textarea
              value={contract.splits}
              onChange={(e) => setContract({ ...contract, splits: val(e) })}
              placeholder='[{"partyId":"party_…","shareBps":10000}]'
            />
          </Field>
          <button
            className="button gold"
            disabled={!contract.name || !!busy}
            onClick={() =>
              act("Royalty contract", "/admin/commerce/royalty-contract", {
                ...contract,
                publisherId: contract.publisherId || null,
                productId: contract.productId || null,
                editionId: contract.editionId || null,
                territory: contract.territory || null,
                effectiveFrom: contract.effectiveFrom,
                splits: jsonArray(contract.splits),
              })
            }
          >
            Create contract
          </button>
        </FormCard>
        <FormCard title="Payout batch">
          <Two>
            <Field label="Currency">
              <input
                value={payout.currency}
                maxLength={3}
                onChange={(e) => setPayout({ ...payout, currency: val(e).toUpperCase() })}
              />
            </Field>
            <Field label="Period start">
              <input
                type="datetime-local"
                value={payout.periodStart}
                onChange={(e) => setPayout({ ...payout, periodStart: val(e) })}
              />
            </Field>
          </Two>
          <Field label="Period end">
            <input
              type="datetime-local"
              value={payout.periodEnd}
              onChange={(e) => setPayout({ ...payout, periodEnd: val(e) })}
            />
          </Field>
          <button
            className="button gold"
            disabled={!payout.periodStart || !payout.periodEnd || !!busy}
            onClick={() =>
              act("Payout batch", "/admin/commerce/payout-batch", {
                ...payout,
                periodStart: new Date(payout.periodStart).toISOString(),
                periodEnd: new Date(payout.periodEnd).toISOString(),
              })
            }
          >
            Build payout batch
          </button>
        </FormCard>
        <FormCard title="Record payout settlement">
          <Field label="Batch ID">
            <input
              value={settlement.batchId}
              onChange={(e) => setSettlement({ ...settlement, batchId: val(e) })}
            />
          </Field>
          <Field label="Payout item ID">
            <input
              value={settlement.payoutItemId}
              onChange={(e) => setSettlement({ ...settlement, payoutItemId: val(e) })}
            />
          </Field>
          <Field label="Bank/provider payout reference">
            <input
              value={settlement.externalPayoutId}
              onChange={(e) => setSettlement({ ...settlement, externalPayoutId: val(e) })}
            />
          </Field>
          <button
            className="button gold"
            disabled={
              !settlement.batchId ||
              !settlement.payoutItemId ||
              !settlement.externalPayoutId ||
              !!busy
            }
            onClick={() =>
              act("Payout settlement", "/admin/commerce/payout-settle", {
                batchId: settlement.batchId,
                settlements: [
                  {
                    payoutItemId: settlement.payoutItemId,
                    externalPayoutId: settlement.externalPayoutId,
                  },
                ],
              })
            }
          >
            Record settlement
          </button>
          <small className="staff-help">
            Cove never marks a creator payment paid without an external settlement reference.
          </small>
        </FormCard>
      </div>
      <h3 className="staff-audit-title">Royalty & pricing controls</h3>
      <div className="staff-table">
        {(data.finance?.contracts || []).slice(0, 25).map((r: any) => (
          <div className="staff-row" key={r.id}>
            <div>
              <strong>{r.name}</strong>
              <small>
                {r.calculation_basis} · version {r.version}
              </small>
            </div>
            <span>{Number(r.fore_commission_bps || 0) / 100}% Cove</span>
            <span>{r.payment_terms_days}d terms</span>
          </div>
        ))}
        {(data.finance?.payoutBatches || []).slice(0, 20).map((r: any) => (
          <div className="staff-row" key={r.id}>
            <div>
              <strong>Payout {r.id}</strong>
              <small>
                {r.status} · {r.period_start} → {r.period_end}
              </small>
            </div>
            <span>{formatMinorCurrency(Number(r.net_minor || 0), r.currency)} net</span>
            {r.status === "draft" && (
              <button
                className="button outline"
                onClick={() =>
                  act("Approve payout", "/admin/commerce/payout-approve", { batchId: r.id })
                }
              >
                Approve
              </button>
            )}
          </div>
        ))}
      </div>
      {(data.ledgerImbalances || []).length > 0 && (
        <AdminSplit
          title="Ledger balance warnings"
          help="Cove's commerce subledger uses debit-positive / credit-negative double entry. Any non-zero order balance indicates an incomplete or duplicated accounting posting and should be investigated before settlement."
        >
          <div className="staff-list">
            {data.ledgerImbalances.map((r: any) => (
              <div className="staff-list-row" key={`${r.order_id}:${r.currency}`}>
                <strong>
                  {r.order_id} · imbalance{" "}
                  {formatMinorCurrency(Number(r.balance_minor), r.currency)}
                </strong>
                <small>
                  {r.entries} postings · last posted {new Date(r.last_posted_at).toLocaleString()}
                </small>
              </div>
            ))}
          </div>
          <div className="staff-callout">
            <strong>Accounting integrity warning</strong>
            <span>
              Run Stripe reconciliation, then export the ledger and investigate any order that
              remains non-zero.
            </span>
          </div>
        </AdminSplit>
      )}
      <AdminSplit
        title="Reconciliation history"
        help="Reconciliation compares Cove's order/payment state with Stripe, expires abandoned recoverable checkouts, backfills receipt/risk/fee data, and records repair actions."
      >
        <div className="staff-list">
          {(data.reconciliation || []).map((r: any) => (
            <div className="staff-list-row" key={r.id}>
              <strong>
                {r.status} · {r.checked_orders || 0} checked
              </strong>
              <small>
                {r.mismatches || 0} mismatches · {r.repaired || 0} repaired · {r.started_at}
              </small>
            </div>
          ))}
        </div>
        <div className="staff-list">
          {(data.disputes || []).map((d: any) => (
            <div className="staff-list-row" key={d.provider_dispute_id}>
              <strong>
                Dispute · {d.status} · {d.reason}
              </strong>
              <small>
                {d.order_id || "unmatched"} ·{" "}
                {formatMinorCurrency(Number(d.amount_minor), d.currency)}
                {d.evidence_due_at
                  ? ` · evidence due ${new Date(d.evidence_due_at).toLocaleString()}`
                  : ""}
              </small>
            </div>
          ))}
        </div>
      </AdminSplit>
    </div>
  );
}

function RightsPanel({
  token,
  data,
  reload,
}: {
  token: string;
  data: any;
  reload: () => Promise<void>;
}) {
  const [party, setParty] = useState<any>({
    displayName: "",
    partyType: "publisher",
    contactEmail: "",
    referenceCode: "",
    status: "active",
  });
  const [territorySet, setTerritorySet] = useState<any>({
    code: "",
    name: "",
    setType: "custom",
    description: "",
    asOfDate: "",
    includes: "",
    excludes: "",
  });
  const [contract, setContract] = useState<any>({
    referenceCode: "",
    name: "",
    rightsholderPartyId: "",
    status: "active",
    effectiveFrom: "",
    effectiveTo: "",
    languageMatchMode: "all",
    languages: '[{"languageCode":"en","decision":"allow"}]',
    notes: "",
  });
  const [grant, setGrant] = useState<any>({
    editionId: "",
    rightsholderPartyId: "",
    scopeMode: "single",
    territory: "US",
    territorySetId: "",
    includeTokens: "",
    excludeTokens: "",
    scopeAsOfDate: "",
    format: "ebook",
    salesChannel: "retail",
    startsAt: "",
    endsAt: "",
    licenseType: "public-domain",
    contractId: "",
    exclusivity: "nonexclusive",
    drmRequirement: "none",
    subscriptionPermitted: false,
    libraryPermitted: false,
    decision: "allow",
    status: "active",
    promotionRestrictions: '{"discountsPermitted":true,"freePromotionsPermitted":true}',
    contractReference: "",
    source: "operator",
    notes: "",
  });
  const [check, setCheck] = useState<any>({
      productId: "",
      territory: "US",
      salesChannel: "retail",
    }),
    [result, setResult] = useState<any | null>(null),
    [scopePreview, setScopePreview] = useState<any | null>(null),
    [busy, setBusy] = useState("");
  const splitTokens = (raw: string) =>
    String(raw || "")
      .split(/[\s,]+/)
      .map((x) => x.trim())
      .filter(Boolean);
  const setByToken = (token: string) => {
    const clean = token.replace(/^@/, "").toUpperCase();
    return (data.territorySets || []).find(
      (x: any) =>
        String(x.id) === token.replace(/^@/, "") || String(x.code).toUpperCase() === clean,
    );
  };
  const ruleFor = (token: string, effect: "include" | "exclude", asOfDate?: string) => {
    if (token.startsWith("@")) {
      const found = setByToken(token);
      if (!found) throw new Error(`Unknown territory set ${token}`);
      return { effect, targetType: "set", territorySetId: found.id };
    }
    if (token.startsWith("#"))
      return {
        effect,
        targetType: "historical",
        historicalCode: token.slice(1).toUpperCase(),
        asOfDate: asOfDate || null,
      };
    return { effect, targetType: "territory", territoryCode: token.toUpperCase() };
  };
  const buildScopeRules = (g: any) => {
    const rules: any[] = [];
    if (g.scopeMode === "single")
      rules.push({ effect: "include", targetType: "territory", territoryCode: g.territory });
    else if (g.scopeMode === "set") {
      if (!g.territorySetId) throw new Error("Choose a territory set.");
      rules.push({ effect: "include", targetType: "set", territorySetId: g.territorySetId });
    } else if (g.scopeMode === "worldwide")
      rules.push({ effect: "include", targetType: "set", territorySetId: "rset_world" });
    for (const t of splitTokens(g.includeTokens))
      rules.push(ruleFor(t, "include", g.scopeAsOfDate || undefined));
    for (const t of splitTokens(g.excludeTokens))
      rules.push(ruleFor(t, "exclude", g.scopeAsOfDate || undefined));
    return rules;
  };
  const saveParty = async () => {
    setBusy("party");
    try {
      await adminApi("/admin/commerce/rights-party", token, "POST", {
        ...party,
        publisherId: null,
        contributorId: null,
      });
      toast.success("Rightsholder saved");
      setParty({ ...party, displayName: "", contactEmail: "", referenceCode: "" });
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const saveSet = async () => {
    setBusy("set");
    try {
      const rules = [
        ...splitTokens(territorySet.includes).map((x) =>
          ruleFor(x, "include", territorySet.asOfDate || undefined),
        ),
        ...splitTokens(territorySet.excludes).map((x) =>
          ruleFor(x, "exclude", territorySet.asOfDate || undefined),
        ),
      ];
      const r: any = await adminApi("/admin/commerce/territory-set", token, "POST", {
        ...territorySet,
        asOfDate: territorySet.asOfDate || null,
        rules,
      });
      toast.success(`Territory set saved · ${r.memberCount} markets`);
      setTerritorySet({
        code: "",
        name: "",
        setType: "custom",
        description: "",
        asOfDate: "",
        includes: "",
        excludes: "",
      });
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const saveContract = async () => {
    setBusy("contract");
    try {
      await adminApi("/admin/commerce/rights-contract", token, "POST", {
        ...contract,
        rightsholderPartyId: contract.rightsholderPartyId || null,
        effectiveFrom: contract.effectiveFrom
          ? new Date(contract.effectiveFrom).toISOString()
          : null,
        effectiveTo: contract.effectiveTo ? new Date(contract.effectiveTo).toISOString() : null,
        languages: jsonArray(contract.languages),
      });
      toast.success("Rights contract saved");
      setContract({ ...contract, id: undefined, referenceCode: "", name: "", notes: "" });
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const previewScope = async () => {
    setBusy("preview");
    try {
      const r = await adminApi<any>("/admin/commerce/territory-expand", token, "POST", {
        scopeMode: grant.scopeMode,
        territory: grant.territory,
        territorySetId: grant.territorySetId || null,
        scopeRules: buildScopeRules(grant),
      });
      setScopePreview(r);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const saveGrant = async () => {
    setBusy("grant");
    try {
      const r: any = await adminApi("/admin/commerce/rights-grant", token, "POST", {
        ...grant,
        scopeRules: buildScopeRules(grant),
        rightsholderPartyId: grant.rightsholderPartyId || null,
        contractId: grant.contractId || null,
        startsAt: grant.startsAt ? new Date(grant.startsAt).toISOString() : null,
        endsAt: grant.endsAt ? new Date(grant.endsAt).toISOString() : null,
        promotionRestrictions: jsonObject(grant.promotionRestrictions),
      });
      toast.success(`Rights grant saved · ${r.territoryCount} markets`);
      setGrant({ ...grant, id: undefined, editionId: "", contractReference: "", notes: "" });
      setScopePreview(null);
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const runCheck = async () => {
    setBusy("check");
    try {
      const r = await adminApi<any>("/admin/commerce/rights-check", token, "POST", {
        ...check,
        persist: true,
      });
      setResult(r);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const editGrant = (r: any) => {
    const scopes = (data.grantScopes || []).filter((x: any) => x.grant_id === r.id),
      inc = scopes.filter((x: any) => x.effect === "include"),
      exc = scopes.filter((x: any) => x.effect === "exclude");
    const token = (x: any) =>
      x.target_type === "territory"
        ? x.territory_code
        : x.target_type === "set"
          ? `@${(data.territorySets || []).find((s: any) => s.id === x.territory_set_id)?.code || x.territory_set_id}`
          : `#${x.historical_code}`;
    let scopeMode = "expression",
      territory = "US",
      territorySetId = "";
    if (inc.length === 1 && !exc.length && inc[0].target_type === "territory") {
      scopeMode = "single";
      territory = inc[0].territory_code;
    } else if (inc.length === 1 && !exc.length && inc[0].territory_set_id === "rset_world")
      scopeMode = "worldwide";
    else if (inc.length === 1 && !exc.length && inc[0].target_type === "set") {
      scopeMode = "set";
      territorySetId = inc[0].territory_set_id;
    }
    setGrant({
      id: r.id,
      editionId: r.edition_id,
      rightsholderPartyId: r.rightsholder_party_id || "",
      scopeMode,
      territory,
      territorySetId,
      includeTokens: scopeMode === "expression" ? inc.map(token).join(", ") : "",
      excludeTokens: exc.map(token).join(", "),
      scopeAsOfDate: scopes.find((x: any) => x.as_of_date)?.as_of_date || "",
      format: r.format,
      salesChannel: r.sales_channel,
      startsAt: r.starts_at ? String(r.starts_at).slice(0, 16) : "",
      endsAt: r.ends_at ? String(r.ends_at).slice(0, 16) : "",
      licenseType: r.license_type,
      contractId: r.contract_id || "",
      exclusivity: r.exclusivity || "nonexclusive",
      drmRequirement: r.drm_requirement || "none",
      subscriptionPermitted: !!r.subscription_permitted,
      libraryPermitted: !!r.library_permitted,
      decision: r.decision || "allow",
      status: r.status || "active",
      promotionRestrictions: r.promotion_restrictions_json || "{}",
      contractReference: r.contract_reference || "",
      source: r.source || "operator",
      notes: r.notes || "",
    });
    setScopePreview(null);
  };
  const editSet = (r: any) => {
    if (r.is_system) return;
    const rules = (data.territorySetRules || []).filter((x: any) => x.set_id === r.id),
      tok = (x: any) =>
        x.target_type === "territory"
          ? x.territory_code
          : x.target_type === "set"
            ? `@${(data.territorySets || []).find((s: any) => s.id === x.target_set_id)?.code || x.target_set_id}`
            : `#${x.historical_code}`;
    setTerritorySet({
      id: r.id,
      code: r.code,
      name: r.name,
      setType: r.set_type,
      description: r.description || "",
      asOfDate: r.as_of_date || "",
      includes: rules
        .filter((x: any) => x.effect === "include")
        .map(tok)
        .join(", "),
      excludes: rules
        .filter((x: any) => x.effect === "exclude")
        .map(tok)
        .join(", "),
    });
  };
  const editContract = (r: any) =>
    setContract({
      id: r.id,
      referenceCode: r.reference_code,
      name: r.name,
      rightsholderPartyId: r.rightsholder_party_id || "",
      status: r.status,
      effectiveFrom: r.effective_from ? String(r.effective_from).slice(0, 16) : "",
      effectiveTo: r.effective_to ? String(r.effective_to).slice(0, 16) : "",
      languageMatchMode: r.language_match_mode || "all",
      languages: JSON.stringify(
        (data.contractLanguages || [])
          .filter((x: any) => x.contract_id === r.id)
          .map((x: any) => ({
            languageCode: x.language_code,
            decision: x.decision,
            format: x.format || null,
            salesChannel: x.sales_channel || null,
            startsAt: x.starts_at || null,
            endsAt: x.ends_at || null,
            notes: x.notes || "",
          })),
        null,
        2,
      ),
      notes: r.notes || "",
    });
  return (
    <div className="staff-section">
      <div className="staff-section-heading">
        <div>
          <h3>Rights, contracts & territorial availability</h3>
          <p>
            Contract-grade, fail-closed availability. Territory sets are templates; each grant
            snapshots its resolved markets so later set edits cannot silently rewrite an executed
            license.
          </p>
        </div>
        <ShieldCheck size={22} />
      </div>
      <div className="staff-dashboard-grid">
        <FormCard title="Rightsholder">
          <Field label="Display name">
            <input
              value={party.displayName}
              onChange={(e) => setParty({ ...party, displayName: val(e) })}
            />
          </Field>
          <Two>
            <Field label="Type">
              <select
                value={party.partyType}
                onChange={(e) => setParty({ ...party, partyType: val(e) })}
              >
                <option>publisher</option>
                <option>author</option>
                <option>agent</option>
                <option>distributor</option>
                <option>estate</option>
                <option>licensor</option>
                <option>other</option>
              </select>
            </Field>
            <Field label="Status">
              <select value={party.status} onChange={(e) => setParty({ ...party, status: val(e) })}>
                <option>active</option>
                <option>inactive</option>
              </select>
            </Field>
          </Two>
          <Field label="Contact email">
            <input
              type="email"
              value={party.contactEmail}
              onChange={(e) => setParty({ ...party, contactEmail: val(e) })}
            />
          </Field>
          <Field label="Contract / party reference">
            <input
              value={party.referenceCode}
              onChange={(e) => setParty({ ...party, referenceCode: val(e) })}
            />
          </Field>
          <button
            className="button gold"
            disabled={!party.displayName || !!busy}
            onClick={saveParty}
          >
            <Save size={15} />
            Save rightsholder
          </button>
        </FormCard>
        <FormCard title={territorySet.id ? "Edit territory set" : "Territory set"}>
          <Two>
            <Field label="Code">
              <input
                value={territorySet.code}
                onChange={(e) =>
                  setTerritorySet({
                    ...territorySet,
                    code: val(e)
                      .toUpperCase()
                      .replace(/[^A-Z0-9_]/g, ""),
                  })
                }
                placeholder="WORLD_EX_AU_GB"
              />
            </Field>
            <Field label="Name">
              <input
                value={territorySet.name}
                onChange={(e) => setTerritorySet({ ...territorySet, name: val(e) })}
              />
            </Field>
          </Two>
          <Field label="Includes">
            <input
              value={territorySet.includes}
              onChange={(e) => setTerritorySet({ ...territorySet, includes: val(e) })}
              placeholder="@WORLD or US, CA, @EU, #SU"
            />
          </Field>
          <Field label="Excludes">
            <input
              value={territorySet.excludes}
              onChange={(e) => setTerritorySet({ ...territorySet, excludes: val(e) })}
              placeholder="GB, AU, @EEA"
            />
          </Field>
          <Two>
            <Field label="Historical as-of date">
              <input
                type="date"
                value={territorySet.asOfDate || ""}
                onChange={(e) => setTerritorySet({ ...territorySet, asOfDate: val(e) })}
              />
            </Field>
            <Field label="Type">
              <select
                value={territorySet.setType}
                onChange={(e) => setTerritorySet({ ...territorySet, setType: val(e) })}
              >
                <option>custom</option>
                <option>region</option>
                <option>market</option>
              </select>
            </Field>
          </Two>
          <Field label="Description">
            <textarea
              value={territorySet.description}
              onChange={(e) => setTerritorySet({ ...territorySet, description: val(e) })}
            />
          </Field>
          <button
            className="button gold"
            disabled={!territorySet.code || !territorySet.name || !!busy}
            onClick={saveSet}
          >
            <Save size={15} />
            Save territory set
          </button>
          <small className="staff-help">
            <strong>@SET</strong> includes another named set. <strong>#SU</strong> expands a
            historical entity to configured modern successor markets; ambiguous codes such as CS
            require an as-of date.
          </small>
        </FormCard>
        <FormCard title={contract.id ? "Edit rights contract" : "Rights contract"}>
          <Two>
            <Field label="Reference">
              <input
                value={contract.referenceCode}
                onChange={(e) => setContract({ ...contract, referenceCode: val(e) })}
              />
            </Field>
            <Field label="Name">
              <input
                value={contract.name}
                onChange={(e) => setContract({ ...contract, name: val(e) })}
              />
            </Field>
          </Two>
          <Field label="Rightsholder">
            <select
              value={contract.rightsholderPartyId}
              onChange={(e) => setContract({ ...contract, rightsholderPartyId: val(e) })}
            >
              <option value="">Unspecified</option>
              {(data.parties || [])
                .filter((p: any) => p.status === "active")
                .map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.display_name}
                  </option>
                ))}
            </select>
          </Field>
          <Two>
            <Field label="Language match">
              <select
                value={contract.languageMatchMode}
                onChange={(e) => setContract({ ...contract, languageMatchMode: val(e) })}
              >
                <option value="all">all edition languages</option>
                <option value="any">any licensed language</option>
              </select>
            </Field>
            <Field label="Status">
              <select
                value={contract.status}
                onChange={(e) => setContract({ ...contract, status: val(e) })}
              >
                <option>draft</option>
                <option>active</option>
                <option>suspended</option>
                <option>expired</option>
                <option>terminated</option>
              </select>
            </Field>
          </Two>
          <Two>
            <Field label="Effective from">
              <input
                type="datetime-local"
                value={contract.effectiveFrom}
                onChange={(e) => setContract({ ...contract, effectiveFrom: val(e) })}
              />
            </Field>
            <Field label="Effective to">
              <input
                type="datetime-local"
                value={contract.effectiveTo}
                onChange={(e) => setContract({ ...contract, effectiveTo: val(e) })}
              />
            </Field>
          </Two>
          <Field label="Language rights (JSON)">
            <textarea
              className="staff-codearea"
              value={contract.languages}
              onChange={(e) => setContract({ ...contract, languages: val(e) })}
            />
          </Field>
          <Field label="Notes">
            <textarea
              value={contract.notes}
              onChange={(e) => setContract({ ...contract, notes: val(e) })}
            />
          </Field>
          <button
            className="button gold"
            disabled={!contract.referenceCode || !contract.name || !!busy}
            onClick={saveContract}
          >
            <Save size={15} />
            Save contract
          </button>
          <small className="staff-help">
            Language rules may optionally target one format/channel and their own effective dates.
            Deny rules override allowed languages.
          </small>
        </FormCard>
        <FormCard title={grant.id ? "Edit distribution right" : "Distribution right"}>
          <Field label="Edition ID">
            <input
              value={grant.editionId}
              onChange={(e) => setGrant({ ...grant, editionId: val(e) })}
              placeholder="ed_…"
            />
          </Field>
          <Field label="Rightsholder">
            <select
              value={grant.rightsholderPartyId}
              onChange={(e) => setGrant({ ...grant, rightsholderPartyId: val(e) })}
            >
              <option value="">None (public domain only)</option>
              {(data.parties || [])
                .filter((p: any) => p.status === "active")
                .map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.display_name}
                  </option>
                ))}
            </select>
          </Field>
          <Two>
            <Field label="Scope mode">
              <select
                value={grant.scopeMode}
                onChange={(e) => setGrant({ ...grant, scopeMode: val(e) })}
              >
                <option value="single">single country</option>
                <option value="set">named set</option>
                <option value="worldwide">worldwide</option>
                <option value="expression">custom expression</option>
              </select>
            </Field>
            {grant.scopeMode === "single" ? (
              <Field label="Territory">
                <input
                  maxLength={2}
                  value={grant.territory}
                  onChange={(e) => setGrant({ ...grant, territory: val(e).toUpperCase() })}
                />
              </Field>
            ) : grant.scopeMode === "set" ? (
              <Field label="Territory set">
                <select
                  value={grant.territorySetId}
                  onChange={(e) => setGrant({ ...grant, territorySetId: val(e) })}
                >
                  <option value="">Choose set</option>
                  {(data.territorySets || [])
                    .filter((x: any) => x.status === "active")
                    .map((x: any) => (
                      <option key={x.id} value={x.id}>
                        {x.code} · {x.member_count} markets
                      </option>
                    ))}
                </select>
              </Field>
            ) : (
              <Field label="Base">
                <input
                  value={grant.scopeMode === "worldwide" ? "WORLD" : "Custom includes below"}
                  disabled
                />
              </Field>
            )}
          </Two>
          <Two>
            <Field label="Additional includes">
              <input
                value={grant.includeTokens}
                onChange={(e) => setGrant({ ...grant, includeTokens: val(e) })}
                placeholder="US, @EU, #SU"
              />
            </Field>
            <Field label="Exclusions">
              <input
                value={grant.excludeTokens}
                onChange={(e) => setGrant({ ...grant, excludeTokens: val(e) })}
                placeholder="GB, AU, @EEA"
              />
            </Field>
          </Two>
          <Field label="Historical as-of date">
            <input
              type="date"
              value={grant.scopeAsOfDate}
              onChange={(e) => setGrant({ ...grant, scopeAsOfDate: val(e) })}
            />
          </Field>
          <button className="button outline" disabled={!!busy} onClick={previewScope}>
            Expand scope
          </button>
          {scopePreview && (
            <div className="staff-callout">
              <strong>{scopePreview.count} resolved markets</strong>
              <span>{scopePreview.summary}</span>
              <small>
                {scopePreview.territories.slice(0, 40).join(", ")}
                {scopePreview.count > 40 ? " …" : ""}
              </small>
            </div>
          )}
          <Two>
            <Field label="Format">
              <select value={grant.format} onChange={(e) => setGrant({ ...grant, format: val(e) })}>
                <option>ebook</option>
                <option>audiobook</option>
              </select>
            </Field>
            <Field label="Sales channel">
              <select
                value={grant.salesChannel}
                onChange={(e) => setGrant({ ...grant, salesChannel: val(e) })}
              >
                <option>retail</option>
                <option>subscription</option>
                <option>library</option>
              </select>
            </Field>
          </Two>
          <Two>
            <Field label="License type">
              <input
                value={grant.licenseType}
                onChange={(e) => setGrant({ ...grant, licenseType: val(e) })}
              />
            </Field>
            <Field label="Exclusivity">
              <select
                value={grant.exclusivity}
                onChange={(e) => setGrant({ ...grant, exclusivity: val(e) })}
              >
                <option>nonexclusive</option>
                <option>exclusive</option>
                <option>sole</option>
              </select>
            </Field>
          </Two>
          <Field label="Rights contract">
            <select
              value={grant.contractId}
              onChange={(e) => setGrant({ ...grant, contractId: val(e) })}
            >
              <option value="">No contract-language restrictions</option>
              {(data.contracts || [])
                .filter((x: any) => ["active", "draft"].includes(x.status))
                .map((x: any) => (
                  <option key={x.id} value={x.id}>
                    {x.reference_code} · {x.name}
                  </option>
                ))}
            </select>
          </Field>
          <Two>
            <Field label="Decision">
              <select
                value={grant.decision}
                onChange={(e) => setGrant({ ...grant, decision: val(e) })}
              >
                <option>allow</option>
                <option>deny</option>
              </select>
            </Field>
            <Field label="Status">
              <select value={grant.status} onChange={(e) => setGrant({ ...grant, status: val(e) })}>
                <option>draft</option>
                <option>active</option>
                <option>suspended</option>
                <option>revoked</option>
                <option>expired</option>
              </select>
            </Field>
          </Two>
          <Field label="DRM requirement">
            <input
              value={grant.drmRequirement}
              onChange={(e) => setGrant({ ...grant, drmRequirement: val(e) })}
              placeholder="none, required, watermark, adobe, lcp…"
            />
          </Field>
          <Two>
            <Field label="Starts at">
              <input
                type="datetime-local"
                value={grant.startsAt}
                onChange={(e) => setGrant({ ...grant, startsAt: val(e) })}
              />
            </Field>
            <Field label="Ends at">
              <input
                type="datetime-local"
                value={grant.endsAt}
                onChange={(e) => setGrant({ ...grant, endsAt: val(e) })}
              />
            </Field>
          </Two>
          <Two>
            <label className="staff-check">
              <input
                type="checkbox"
                checked={grant.subscriptionPermitted}
                onChange={(e) => setGrant({ ...grant, subscriptionPermitted: e.target.checked })}
              />
              Subscription permitted
            </label>
            <label className="staff-check">
              <input
                type="checkbox"
                checked={grant.libraryPermitted}
                onChange={(e) => setGrant({ ...grant, libraryPermitted: e.target.checked })}
              />
              Library permitted
            </label>
          </Two>
          <Field label="Promotion restrictions (JSON)">
            <textarea
              value={grant.promotionRestrictions}
              onChange={(e) => setGrant({ ...grant, promotionRestrictions: val(e) })}
            />
          </Field>
          <Field label="Contract reference">
            <input
              value={grant.contractReference}
              onChange={(e) => setGrant({ ...grant, contractReference: val(e) })}
            />
          </Field>
          <Field label="Notes">
            <textarea value={grant.notes} onChange={(e) => setGrant({ ...grant, notes: val(e) })} />
          </Field>
          <button
            className="button gold"
            disabled={
              !grant.editionId ||
              (!grant.rightsholderPartyId &&
                String(grant.licenseType).toLowerCase() !== "public-domain") ||
              !!busy
            }
            onClick={saveGrant}
          >
            <Save size={15} />
            Save right
          </button>
        </FormCard>
        <FormCard title="Availability decision tester">
          <Field label="Product ID">
            <input
              value={check.productId}
              onChange={(e) => setCheck({ ...check, productId: val(e) })}
              placeholder="product_…"
            />
          </Field>
          <Two>
            <Field label="Territory">
              <input
                maxLength={2}
                value={check.territory}
                onChange={(e) => setCheck({ ...check, territory: val(e).toUpperCase() })}
              />
            </Field>
            <Field label="Channel">
              <select
                value={check.salesChannel}
                onChange={(e) => setCheck({ ...check, salesChannel: val(e) })}
              >
                <option>retail</option>
                <option>subscription</option>
                <option>library</option>
              </select>
            </Field>
          </Two>
          <button
            className="button outline"
            disabled={!check.productId || !!busy}
            onClick={runCheck}
          >
            Evaluate
          </button>
          {result && (
            <div className="staff-callout">
              <strong>
                {result.allowed ? "AVAILABLE" : "BLOCKED"} · {result.reasonCode}
              </strong>
              <span>
                {result.territory} · {result.format} · {result.salesChannel}
              </span>
              <small>
                {result.grantId || "No matching grant"}
                {result.contractReference ? ` · contract ${result.contractReference}` : ""}
              </small>
            </div>
          )}
          <small className="staff-help">
            Uses the same territorial, language, channel, date and DRM resolver as checkout and
            delivery. The decision is append-only audit evidence.
          </small>
        </FormCard>
      </div>
      <h3 className="staff-audit-title">Named territory sets</h3>
      <div className="staff-table">
        {(data.territorySets || []).map((r: any) => (
          <button
            className="staff-row"
            key={r.id}
            onClick={() => editSet(r)}
            disabled={!!r.is_system}
          >
            <div>
              <strong>
                {r.code} · {r.name}
              </strong>
              <small>{r.description || r.set_type}</small>
            </div>
            <span>{r.member_count} markets</span>
            <span>{r.is_system ? "system" : "custom"}</span>
          </button>
        ))}
      </div>
      <h3 className="staff-audit-title">Rights contracts</h3>
      <div className="staff-table">
        {(data.contracts || []).map((r: any) => (
          <button className="staff-row" key={r.id} onClick={() => editContract(r)}>
            <div>
              <strong>
                {r.reference_code} · {r.name}
              </strong>
              <small>{r.rightsholder_name || "No fixed rightsholder"}</small>
            </div>
            <span>{r.language_match_mode} language match</span>
            <span>{r.status}</span>
          </button>
        ))}
      </div>
      <h3 className="staff-audit-title">License conflicts</h3>
      <div className="staff-table">
        {!(data.conflicts || []).length && (
          <div className="staff-row">
            <div>
              <strong>No overlapping-license conflicts detected</strong>
              <small>
                Active/draft grants are checked across dates, territory snapshots, channels,
                formats, language rights and exclusivity.
              </small>
            </div>
          </div>
        )}
        {(data.conflicts || []).slice(0, 80).map((r: any, i: number) => (
          <div className="staff-row" key={`${r.grantAId}-${r.grantBId}-${i}`}>
            <div>
              <strong>
                {r.severity.toUpperCase()} · {r.code}
              </strong>
              <small>{r.message}</small>
            </div>
            <span>
              {r.territoryCount} markets · {r.channels.join(", ")}
            </span>
            <span>
              {r.grantAId} ↔ {r.grantBId}
            </span>
          </div>
        ))}
      </div>
      <h3 className="staff-audit-title">Active and recent grants</h3>
      <div className="staff-table">
        {(data.grants || []).slice(0, 80).map((r: any) => (
          <button className="staff-row" key={r.id} onClick={() => editGrant(r)}>
            <div>
              <strong>{r.edition_title || r.edition_id}</strong>
              <small>
                {r.rightsholder_name || "Unspecified rightsholder"} · {r.license_type}
                {r.contract_name ? ` · ${r.contract_name}` : ""}
              </small>
            </div>
            <span>
              {r.scope_summary || `${r.territory_count || 1} market(s)`} · {r.format} ·{" "}
              {r.sales_channel}
            </span>
            <span>
              {r.decision} / {r.status}
            </span>
          </button>
        ))}
      </div>
      <h3 className="staff-audit-title">Decision audit</h3>
      <div className="staff-table">
        {(data.decisions || []).slice(0, 30).map((r: any) => (
          <div className="staff-row" key={r.id}>
            <div>
              <strong>
                {r.decision.toUpperCase()} · {r.reason_code}
              </strong>
              <small>
                {r.product_id || r.edition_id} · {r.evaluated_at}
              </small>
            </div>
            <span>
              {r.territory_code} · {r.format} · {r.sales_channel}
            </span>
            <span>{r.grant_id || "no grant"}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function PreviewPolicies({ token }: { token: string }) {
  const [rows, setRows] = useState<any[]>([]),
    [busy, setBusy] = useState(false),
    [x, setX] = useState<any>({
      editionId: "",
      enabled: true,
      mode: "percent",
      limitValue: 10,
      maxPercentage: 20,
      startsAt: "",
      endsAt: "",
    });
  async function load() {
    try {
      const r = await adminApi<any>("/admin/preview-policies", token);
      setRows(r.policies || []);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, [token]);
  async function save() {
    setBusy(true);
    try {
      await adminApi("/admin/preview-policy", token, "POST", {
        ...x,
        limitValue: Number(x.limitValue),
        maxPercentage: Number(x.maxPercentage),
        startsAt: x.startsAt || null,
        endsAt: x.endsAt || null,
      });
      toast.success("Preview policy saved; the next sample uses a new derivative version.");
      setX({ ...x, editionId: "" });
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <AdminSplit
      title="Protected preview policies"
      help="Samples are server-generated derivative EPUBs keyed by source asset version + policy version. Full commercial assets remain entitlement-gated; changing a policy increments its version so old derivatives are no longer selected."
    >
      <FormCard title="Edition preview policy">
        <Field label="Edition ID">
          <input
            value={x.editionId}
            onChange={(e) => setX({ ...x, editionId: val(e) })}
            placeholder="ed_…"
          />
        </Field>
        <Two>
          <Field label="Mode">
            <select value={x.mode} onChange={(e) => setX({ ...x, mode: val(e) })}>
              <option value="percent">Percent of spine</option>
              <option value="chapters">First spine items / chapters</option>
            </select>
          </Field>
          <Field label={x.mode === "percent" ? "Preview percent" : "Chapter/spine count"}>
            <input
              type="number"
              min="1"
              max="50"
              value={x.limitValue}
              onChange={(e) => setX({ ...x, limitValue: val(e) })}
            />
          </Field>
        </Two>
        <Field label="Hard maximum % of complete spine">
          <input
            type="number"
            min="1"
            max="50"
            value={x.maxPercentage}
            onChange={(e) => setX({ ...x, maxPercentage: val(e) })}
          />
          <small className="staff-help">
            This cap also constrains chapter-count policies so an unusually short book cannot
            accidentally expose most of itself.
          </small>
        </Field>
        <Two>
          <Field label="Starts at">
            <input
              type="datetime-local"
              value={(x.startsAt || "").replace(/Z$/, " ").trim().slice(0, 16)}
              onChange={(e) =>
                setX({
                  ...x,
                  startsAt: e.target.value ? new Date(e.target.value).toISOString() : "",
                })
              }
            />
          </Field>
          <Field label="Ends at">
            <input
              type="datetime-local"
              value={(x.endsAt || "").replace(/Z$/, " ").trim().slice(0, 16)}
              onChange={(e) =>
                setX({ ...x, endsAt: e.target.value ? new Date(e.target.value).toISOString() : "" })
              }
            />
          </Field>
        </Two>
        <label className="staff-check">
          <input
            type="checkbox"
            checked={x.enabled}
            onChange={(e) => setX({ ...x, enabled: e.target.checked })}
          />
          Preview enabled
        </label>
        <button className="button gold" disabled={busy || !x.editionId} onClick={save}>
          <Save size={15} />
          {busy ? "Saving…" : "Save policy"}
        </button>
      </FormCard>
      <div className="staff-list">
        {rows.map((r) => (
          <button
            key={r.edition_id}
            className="staff-list-row"
            onClick={() =>
              setX({
                editionId: r.edition_id,
                enabled: !!r.enabled,
                mode: r.mode,
                limitValue: r.limit_value,
                maxPercentage: r.max_percentage,
                startsAt: r.starts_at || "",
                endsAt: r.ends_at || "",
              })
            }
          >
            <strong>{r.title}</strong>
            <small>
              {r.edition_id} · {r.enabled ? "enabled" : "disabled"} · {r.mode} {r.limit_value} · v
              {r.version}
            </small>
          </button>
        ))}
      </div>
    </AdminSplit>
  );
}

function Recommendations({
  token,
  data,
  reload,
}: {
  token: string;
  data: Snapshot["recommendations"];
  reload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState("");
  const [x, setX] = useState<any>({
    experimentKey: "",
    surface: "home:recommended",
    status: "draft",
    variants:
      '[{"key":"control","weight":50,"config":{"explorationRate":0.08,"diversityStrength":1}},{"key":"treatment","weight":50,"config":{"explorationRate":0.12,"diversityStrength":1.2,"sourceWeights":{"collaborative":1.15}}}]',
    startsAt: "",
    endsAt: "",
  });
  const [model, setModel] = useState<any>({
    modelKey: "fore-hybrid",
    version: "2",
    status: "draft",
    algorithm: "multi-candidate-hybrid",
    config:
      '{"candidateGenerators":["content","collaborative","affinity","trending"],"explorationRate":0.08,"diversityStrength":1,"maxCandidates":450}',
  });
  const run = async (label: string, path: string, body: unknown = {}) => {
    setBusy(label);
    try {
      await adminApi(path, token, "POST", body);
      toast.success(`${label} complete`);
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const rebuild = async () => {
    setBusy("neighbors");
    try {
      let after = "",
        batches = 0,
        total = 0;
      while (batches < 100) {
        const r = await adminApi<any>("/admin/recommendations/neighbors", token, "POST", {
          limit: 100,
          afterProductId: after,
        });
        total += Number(r.neighbors || 0);
        batches++;
        if (r.done || !r.nextAfter) break;
        after = String(r.nextAfter);
      }
      toast.success(`Neighbor rebuild wrote ${total.toLocaleString()} relationships`);
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const saveExperiment = async () => {
    try {
      const variants = jsonArray(x.variants);
      await adminApi("/admin/recommendations/experiment", token, "POST", {
        ...x,
        variants,
        startsAt: x.startsAt || null,
        endsAt: x.endsAt || null,
      });
      toast.success("Recommendation experiment saved");
      setX({ ...x, experimentKey: "", status: "draft" });
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const saveModel = async () => {
    try {
      await adminApi("/admin/recommendations/model", token, "POST", {
        ...model,
        config: jsonObject(model.config),
      });
      toast.success(
        model.status === "active" ? "Recommendation model activated" : "Recommendation model saved",
      );
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <div>
      <div className="staff-section-heading">
        <div>
          <h2>Recommendation platform</h2>
          <p>
            Model health, nearline features, candidate relationships, ranking experiments, and
            validated recommendation performance.
          </p>
        </div>
        <div className="staff-action-row">
          <button
            className="button outline"
            disabled={!!busy}
            onClick={() => run("Metrics refresh", "/admin/recommendations/metrics")}
          >
            <RefreshCcw size={14} />
            Refresh metrics
          </button>
          <button
            className="button outline"
            disabled={!!busy}
            onClick={() => run("Job drain", "/admin/recommendations/jobs", { limit: 100 })}
          >
            Process jobs
          </button>
          <button
            className="button outline"
            disabled={!!busy}
            onClick={() =>
              run("Offline evaluation", "/admin/recommendations/evaluate", { windowDays: 30 })
            }
          >
            Evaluate 30d
          </button>
          <button className="button outline" disabled={!!busy} onClick={rebuild}>
            Rebuild neighbors
          </button>
        </div>
      </div>
      <div className="staff-kpis">
        <Kpi
          label="Interaction events · 24h"
          value={Number(data.events24h || 0).toLocaleString()}
        />
        <Kpi label="User features" value={Number(data.features || 0).toLocaleString()} />
        <Kpi label="Item neighbors" value={Number(data.neighbors || 0).toLocaleString()} />
        <Kpi label="Requests · 24h" value={Number(data.requests24h || 0).toLocaleString()} />
        <Kpi
          label="Stale feature users"
          value={Number(data.staleFeatureUsers || 0).toLocaleString()}
        />
        <Kpi label="Dead jobs" value={Number(data.deadJobs || 0).toLocaleString()} />
      </div>
      <div className="staff-split">
        <FormCard title="Ranking experiment">
          <Two>
            <Field label="Experiment key">
              <input
                value={x.experimentKey}
                onChange={(e) =>
                  setX({
                    ...x,
                    experimentKey: val(e)
                      .toLowerCase()
                      .replace(/[^a-z0-9-]/g, "-"),
                  })
                }
              />
            </Field>
            <Field label="Surface">
              <input
                value={x.surface}
                onChange={(e) => setX({ ...x, surface: val(e) })}
                placeholder="home:recommended"
              />
            </Field>
          </Two>
          <Field label="Status">
            <select value={x.status} onChange={(e) => setX({ ...x, status: val(e) })}>
              <option>draft</option>
              <option>published</option>
              <option>paused</option>
              <option>completed</option>
            </select>
          </Field>
          <Field label="Weighted variants + ranking controls (JSON)">
            <textarea value={x.variants} onChange={(e) => setX({ ...x, variants: val(e) })} />
          </Field>
          <Two>
            <Field label="Starts at">
              <input
                type="datetime-local"
                value={(x.startsAt || "").replace(/Z$/, " ").trim().slice(0, 16)}
                onChange={(e) =>
                  setX({
                    ...x,
                    startsAt: e.target.value ? new Date(e.target.value).toISOString() : "",
                  })
                }
              />
            </Field>
            <Field label="Ends at">
              <input
                type="datetime-local"
                value={(x.endsAt || "").replace(/Z$/, " ").trim().slice(0, 16)}
                onChange={(e) =>
                  setX({
                    ...x,
                    endsAt: e.target.value ? new Date(e.target.value).toISOString() : "",
                  })
                }
              />
            </Field>
          </Two>
          <SaveButton onClick={saveExperiment} />
        </FormCard>
        <div className="staff-list">
          {(data.experiments || []).map((r: any) => (
            <button
              className="staff-list-row"
              key={r.id}
              onClick={() =>
                setX({
                  id: r.id,
                  experimentKey: r.experiment_key,
                  surface: r.surface,
                  status: r.status,
                  variants: r.variants_json,
                  startsAt: r.starts_at || "",
                  endsAt: r.ends_at || "",
                })
              }
            >
              <strong>{r.experiment_key}</strong>
              <small>
                {r.surface} · {r.status}
              </small>
            </button>
          ))}
        </div>
      </div>
      <div className="staff-split">
        <FormCard title="Model registry / deployment">
          <Two>
            <Field label="Model key">
              <input
                value={model.modelKey}
                onChange={(e) => setModel({ ...model, modelKey: val(e) })}
              />
            </Field>
            <Field label="Version">
              <input
                value={model.version}
                onChange={(e) => setModel({ ...model, version: val(e) })}
              />
            </Field>
          </Two>
          <Two>
            <Field label="Algorithm">
              <input
                value={model.algorithm}
                onChange={(e) => setModel({ ...model, algorithm: val(e) })}
              />
            </Field>
            <Field label="Status">
              <select value={model.status} onChange={(e) => setModel({ ...model, status: val(e) })}>
                <option>draft</option>
                <option>active</option>
                <option>retired</option>
              </select>
            </Field>
          </Two>
          <Field label="Runtime config (JSON)">
            <textarea
              value={model.config}
              onChange={(e) => setModel({ ...model, config: val(e) })}
            />
            <small className="staff-help">
              Activation is audited, makes this version the live ranker, and marks learned features
              stale for lazy rebuild.
            </small>
          </Field>
          <SaveButton onClick={saveModel} />
        </FormCard>
        <div className="staff-list">
          {(data.models || []).map((r: any) => (
            <button
              className="staff-list-row"
              key={r.id}
              onClick={() =>
                setModel({
                  modelKey: r.model_key,
                  version: r.version,
                  status: r.status,
                  algorithm: r.algorithm,
                  config: r.config_json || "{}",
                })
              }
            >
              <strong>
                {r.model_key} · v{r.version}
              </strong>
              <small>
                {r.status} · {r.algorithm}
              </small>
            </button>
          ))}
        </div>
      </div>
      <h3 className="staff-audit-title">Surface performance · last 30 days</h3>
      <div className="staff-table">
        {(data.surfaces || []).map((r: any) => (
          <div className="staff-row" key={r.surface}>
            <div>
              <strong>{r.surface}</strong>
              <small>validated visible impressions</small>
            </div>
            <span>{Number(r.impressions || 0).toLocaleString()} impressions</span>
            <span>{Number(r.clicks || 0).toLocaleString()} clicks</span>
            <span>{(Number(r.ctr || 0) * 100).toFixed(2)}% CTR</span>
            <span>
              {Math.round(Number(r.avg_latency_ms || 0))} ms ·{" "}
              {Math.round(Number(r.avg_candidates || 0))} candidates
            </span>
          </div>
        ))}
      </div>
      <h3 className="staff-audit-title">Model evaluation</h3>
      <div className="staff-table">
        {(data.evaluations || []).slice(0, 30).map((r: any) => (
          <div className="staff-row" key={`${r.model_key}:${r.model_version}:${r.surface}`}>
            <div>
              <strong>
                {r.model_key} v{r.model_version} · {r.surface}
              </strong>
              <small>{r.window_days}d offline/observational window</small>
            </div>
            <span>{(Number(r.ctr || 0) * 100).toFixed(2)}% CTR</span>
            <span>{(Number(r.catalog_coverage || 0) * 100).toFixed(1)}% catalog coverage</span>
            <span>{Number(r.source_entropy || 0).toFixed(2)} source entropy</span>
          </div>
        ))}
      </div>
      <h3 className="staff-audit-title">Scorer health · 24h</h3>
      <div className="staff-table">
        {(data.scorers || []).map((r: any) => (
          <div className="staff-row" key={r.scorer_mode}>
            <div>
              <strong>{r.scorer_mode}</strong>
              <small>request execution mode</small>
            </div>
            <span>{Number(r.count || 0).toLocaleString()} requests</span>
            <span>{Math.round(Number(r.avg_latency_ms || 0))} ms avg</span>
          </div>
        ))}
      </div>
      <h3 className="staff-audit-title">Models and queue</h3>
      <div className="staff-table">
        {(data.models || []).map((r: any) => (
          <div className="staff-row" key={r.id}>
            <div>
              <strong>
                {r.model_key} · v{r.version}
              </strong>
              <small>{r.algorithm}</small>
            </div>
            <span>{r.status}</span>
            <span>{r.activated_at ? new Date(r.activated_at).toLocaleString() : "Not active"}</span>
          </div>
        ))}
        {(data.jobs || []).map((r: any) => (
          <div className="staff-row" key={`job:${r.status}`}>
            <div>
              <strong>Jobs · {r.status}</strong>
              <small>feature/metric background work</small>
            </div>
            <span>{Number(r.count || 0).toLocaleString()}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Campaigns({
  token,
  rows,
  reload,
}: {
  token: string;
  rows: any[];
  reload: () => Promise<void>;
}) {
  const [x, setX] = useState<any>({
    slug: "",
    name: "",
    status: "draft",
    campaignType: "editorial",
    priority: 0,
    territoryCode: "",
    languageCode: "",
    audience: "{}",
    startsAt: "",
    endsAt: "",
  });
  const edit = (r: any) =>
    setX({
      id: r.id,
      slug: r.slug,
      name: r.name,
      status: r.status,
      campaignType: r.campaign_type,
      priority: r.priority,
      territoryCode: r.territory_code || "",
      languageCode: r.language_code || "",
      audience: r.audience_json || "{}",
      startsAt: r.starts_at || "",
      endsAt: r.ends_at || "",
    });
  const save = async () => {
    try {
      await adminApi("/admin/merchandising/campaign", token, "POST", {
        ...x,
        priority: Number(x.priority),
        territoryCode: x.territoryCode || null,
        languageCode: x.languageCode || null,
        audience: jsonObject(x.audience),
        startsAt: x.startsAt || null,
        endsAt: x.endsAt || null,
      });
      toast.success("Campaign saved");
      setX({
        slug: "",
        name: "",
        status: "draft",
        campaignType: "editorial",
        priority: 0,
        territoryCode: "",
        languageCode: "",
        audience: "{}",
        startsAt: "",
        endsAt: "",
      });
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <AdminSplit
      title="Campaigns"
      help="Campaigns coordinate scheduling, region/language scope, audience targeting, priority, and the placements that appear together."
    >
      <FormCard title={x.id ? "Edit campaign" : "New campaign"}>
        <Field label="Name">
          <input value={x.name} onChange={(e) => setX({ ...x, name: val(e) })} />
        </Field>
        <Field label="Slug">
          <input
            value={x.slug}
            onChange={(e) =>
              setX({
                ...x,
                slug: val(e)
                  .toLowerCase()
                  .replace(/[^a-z0-9-]/g, "-"),
              })
            }
          />
        </Field>
        <Two>
          <Field label="Status">
            <select value={x.status} onChange={(e) => setX({ ...x, status: val(e) })}>
              <option>draft</option>
              <option>published</option>
              <option>paused</option>
              <option>archived</option>
            </select>
          </Field>
          <Field label="Type">
            <select value={x.campaignType} onChange={(e) => setX({ ...x, campaignType: val(e) })}>
              <option>editorial</option>
              <option>seasonal</option>
              <option>regional</option>
              <option>sponsored</option>
              <option>launch</option>
            </select>
          </Field>
        </Two>
        <Two>
          <Field label="Priority">
            <input
              type="number"
              value={x.priority}
              onChange={(e) => setX({ ...x, priority: val(e) })}
            />
          </Field>
          <Field label="Territory (optional)">
            <input
              value={x.territoryCode}
              maxLength={2}
              onChange={(e) => setX({ ...x, territoryCode: val(e).toUpperCase() })}
              placeholder="US"
            />
          </Field>
        </Two>
        <Field label="Language (optional)">
          <input
            value={x.languageCode}
            onChange={(e) => setX({ ...x, languageCode: val(e).toLowerCase() })}
            placeholder="en"
          />
        </Field>
        <Field label="Audience rules (JSON)">
          <textarea
            value={x.audience}
            onChange={(e) => setX({ ...x, audience: val(e) })}
            placeholder='{"authenticated":true,"minLibrarySize":3}'
          />
        </Field>
        <Two>
          <Field label="Starts at">
            <input
              type="datetime-local"
              value={x.startsAt.replace(/Z$/, "").slice(0, 16)}
              onChange={(e) =>
                setX({
                  ...x,
                  startsAt: e.target.value ? new Date(e.target.value).toISOString() : "",
                })
              }
            />
          </Field>
          <Field label="Ends at">
            <input
              type="datetime-local"
              value={x.endsAt.replace(/Z$/, "").slice(0, 16)}
              onChange={(e) =>
                setX({ ...x, endsAt: e.target.value ? new Date(e.target.value).toISOString() : "" })
              }
            />
          </Field>
        </Two>
        <SaveButton onClick={save} />
      </FormCard>
      <Rows
        rows={rows}
        title={(r) => r.name}
        subtitle={(r) =>
          `${r.status} · ${r.campaign_type} · priority ${r.priority}${r.territory_code ? ` · ${r.territory_code}` : ""}`
        }
        onEdit={edit}
      />
    </AdminSplit>
  );
}

function Placements({
  token,
  data,
  reload,
}: {
  token: string;
  data: any;
  reload: () => Promise<void>;
}) {
  const firstCampaign = data.campaigns[0]?.id || "";
  const firstSlot = data.slots[0]?.slot_key || "";
  const [x, setX] = useState<any>({
    campaignId: firstCampaign,
    slotKey: firstSlot,
    sourceType: "query",
    productId: "",
    collectionId: "",
    query: '{"sort":"popular","limit":12}',
    title: "",
    eyebrow: "",
    body: "",
    ctaLabel: "",
    ctaHref: "",
    badge: "",
    sortOrder: 0,
    weight: 100,
    sponsored: false,
    sponsorName: "",
    territoryCode: "",
    languageCode: "",
    experimentId: "",
    experimentVariant: "",
    imageUrl: "",
    startsAt: "",
    endsAt: "",
    active: true,
  });
  const edit = (r: any) =>
    setX({
      id: r.id,
      campaignId: r.campaign_id,
      slotKey: r.slot_key,
      sourceType: r.source_type,
      productId: r.product_id || "",
      collectionId: r.collection_id || "",
      query: r.query_json || "{}",
      title: r.title || "",
      eyebrow: r.eyebrow || "",
      body: r.body || "",
      ctaLabel: r.cta_label || "",
      ctaHref: r.cta_href || "",
      imageUrl: r.image_url || "",
      badge: r.badge || "",
      sortOrder: r.sort_order,
      weight: r.weight,
      sponsored: !!r.sponsored,
      sponsorName: r.sponsor_name || "",
      territoryCode: r.territory_code || "",
      languageCode: r.language_code || "",
      experimentId: r.experiment_id || "",
      experimentVariant: r.experiment_variant || "",
      startsAt: r.starts_at || "",
      endsAt: r.ends_at || "",
      active: !!r.active,
    });
  const save = async () => {
    try {
      await adminApi("/admin/merchandising/placement", token, "POST", {
        ...x,
        query: jsonObject(x.query),
        productId: x.productId || null,
        collectionId: x.collectionId || null,
        sortOrder: Number(x.sortOrder),
        weight: Number(x.weight),
        territoryCode: x.territoryCode || null,
        languageCode: x.languageCode || null,
        experimentId: x.experimentId || null,
        experimentVariant: x.experimentVariant || null,
        startsAt: x.startsAt || null,
        endsAt: x.endsAt || null,
      });
      toast.success("Placement saved");
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <AdminSplit
      title="Placements"
      help="Placements connect a campaign to a stable storefront slot. They can point at a product, a collection, or a dynamic search rule, and can be scoped to an experiment variant."
    >
      <FormCard title={x.id ? "Edit placement" : "New placement"}>
        <Two>
          <Field label="Campaign">
            <select value={x.campaignId} onChange={(e) => setX({ ...x, campaignId: val(e) })}>
              {data.campaigns.map((r: any) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Slot">
            <select value={x.slotKey} onChange={(e) => setX({ ...x, slotKey: val(e) })}>
              {data.slots.map((r: any) => (
                <option key={r.id} value={r.slot_key}>
                  {r.slot_key}
                </option>
              ))}
            </select>
          </Field>
        </Two>
        <Two>
          <Field label="Source">
            <select value={x.sourceType} onChange={(e) => setX({ ...x, sourceType: val(e) })}>
              <option>query</option>
              <option>personalized</option>
              <option>collection</option>
              <option>product</option>
              <option>editorial</option>
            </select>
          </Field>
          <Field label="Sort order">
            <input
              type="number"
              value={x.sortOrder}
              onChange={(e) => setX({ ...x, sortOrder: val(e) })}
            />
          </Field>
        </Two>
        <Field label="Traffic weight">
          <input
            type="number"
            min="0"
            max="10000"
            value={x.weight}
            onChange={(e) => setX({ ...x, weight: val(e) })}
          />
          <small className="staff-help">
            Used for sticky weighted selection when placements compete at the same campaign priority
            and sort order.
          </small>
        </Field>
        {x.sourceType === "product" && (
          <Field label="Product ID">
            <input value={x.productId} onChange={(e) => setX({ ...x, productId: val(e) })} />
          </Field>
        )}
        {x.sourceType === "collection" && (
          <Field label="Collection">
            <select value={x.collectionId} onChange={(e) => setX({ ...x, collectionId: val(e) })}>
              <option value="">Choose…</option>
              {data.collections.map((r: any) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
          </Field>
        )}
        {(x.sourceType === "query" || x.sourceType === "personalized") && (
          <Field
            label={
              x.sourceType === "personalized"
                ? "Personalized fallback/query rule (JSON)"
                : "Dynamic query (JSON)"
            }
          >
            <textarea
              value={x.query}
              onChange={(e) => setX({ ...x, query: val(e) })}
              placeholder='{"taxonomy":["fiction/fantasy"],"sort":"popular","limit":12}'
            />
          </Field>
        )}
        <Two>
          <Field label="Eyebrow">
            <input value={x.eyebrow} onChange={(e) => setX({ ...x, eyebrow: val(e) })} />
          </Field>
          <Field label="Title">
            <input value={x.title} onChange={(e) => setX({ ...x, title: val(e) })} />
          </Field>
        </Two>
        <Field label="Editorial copy">
          <textarea value={x.body} onChange={(e) => setX({ ...x, body: val(e) })} />
        </Field>
        <Two>
          <Field label="CTA label">
            <input value={x.ctaLabel} onChange={(e) => setX({ ...x, ctaLabel: val(e) })} />
          </Field>
          <Field label="CTA href">
            <input value={x.ctaHref} onChange={(e) => setX({ ...x, ctaHref: val(e) })} />
          </Field>
        </Two>
        <Two>
          <Field label="Image URL">
            <input value={x.imageUrl || ""} onChange={(e) => setX({ ...x, imageUrl: val(e) })} />
          </Field>
          <Field label="Badge">
            <input value={x.badge || ""} onChange={(e) => setX({ ...x, badge: val(e) })} />
          </Field>
        </Two>
        <Two>
          <Field label="Territory">
            <input
              value={x.territoryCode}
              maxLength={2}
              onChange={(e) => setX({ ...x, territoryCode: val(e).toUpperCase() })}
              placeholder="Any"
            />
          </Field>
          <Field label="Language">
            <input
              value={x.languageCode}
              onChange={(e) => setX({ ...x, languageCode: val(e).toLowerCase() })}
              placeholder="Any"
            />
          </Field>
        </Two>
        <Two>
          <Field label="Starts at">
            <input
              type="datetime-local"
              value={(x.startsAt || "").replace(/Z$/, " ").trim().slice(0, 16)}
              onChange={(e) =>
                setX({
                  ...x,
                  startsAt: e.target.value ? new Date(e.target.value).toISOString() : "",
                })
              }
            />
          </Field>
          <Field label="Ends at">
            <input
              type="datetime-local"
              value={(x.endsAt || "").replace(/Z$/, " ").trim().slice(0, 16)}
              onChange={(e) =>
                setX({ ...x, endsAt: e.target.value ? new Date(e.target.value).toISOString() : "" })
              }
            />
          </Field>
        </Two>
        <Two>
          <Field label="Experiment">
            <select value={x.experimentId} onChange={(e) => setX({ ...x, experimentId: val(e) })}>
              <option value="">None</option>
              {data.experiments.map((r: any) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Variant">
            <input
              value={x.experimentVariant}
              onChange={(e) => setX({ ...x, experimentVariant: val(e) })}
              placeholder="control"
            />
          </Field>
        </Two>
        <label className="staff-check">
          <input
            type="checkbox"
            checked={x.sponsored}
            onChange={(e) => setX({ ...x, sponsored: e.target.checked })}
          />
          Sponsored placement
        </label>
        {x.sponsored && (
          <Field label="Sponsor name">
            <input value={x.sponsorName} onChange={(e) => setX({ ...x, sponsorName: val(e) })} />
          </Field>
        )}
        <label className="staff-check">
          <input
            type="checkbox"
            checked={x.active}
            onChange={(e) => setX({ ...x, active: e.target.checked })}
          />
          Active
        </label>
        <SaveButton onClick={save} />
      </FormCard>
      <Rows
        rows={data.placements}
        title={(r) => r.title || r.id}
        subtitle={(r) =>
          `${r.slot_key} · ${r.campaign_name} · ${r.source_type}${r.experiment_variant ? ` · variant ${r.experiment_variant}` : ""}`
        }
        onEdit={edit}
      />
    </AdminSplit>
  );
}

function Collections({
  token,
  rows,
  data,
  reload,
}: {
  token: string;
  rows: any[];
  data: any;
  reload: () => Promise<void>;
}) {
  const [x, setX] = useState<any>({
    slug: "",
    title: "",
    description: "",
    curator: "Cove editors",
    mode: "dynamic",
    query: '{"sort":"popular","limit":12}',
    status: "draft",
    territoryCode: "",
    languageCode: "",
    startsAt: "",
    endsAt: "",
  });
  const [items, setItems] = useState("[]");
  const edit = (r: any) => {
    setX({
      id: r.id,
      slug: r.slug,
      title: r.title,
      description: r.description,
      curator: r.curator,
      mode: r.mode,
      query: r.query_json || "{}",
      status: r.status,
      territoryCode: r.territory_code || "",
      languageCode: r.language_code || "",
      startsAt: r.starts_at || "",
      endsAt: r.ends_at || "",
    });
    const existing = (data.collectionItems || [])
      .filter((item: any) => item.collection_id === r.id)
      .map((item: any) => ({
        productId: item.product_id,
        sortOrder: item.sort_order,
        badge: item.badge || "",
        titleOverride: item.title_override || "",
        subtitleOverride: item.subtitle_override || "",
        startsAt: item.starts_at || null,
        endsAt: item.ends_at || null,
      }));
    setItems(JSON.stringify(existing, null, 2));
  };
  const save = async () => {
    try {
      const saved: any = await adminApi("/admin/merchandising/collection", token, "POST", {
        ...x,
        query: jsonObject(x.query),
        territoryCode: x.territoryCode || null,
        languageCode: x.languageCode || null,
        startsAt: x.startsAt || null,
        endsAt: x.endsAt || null,
      });
      if (x.mode === "manual") {
        const parsed = jsonArray(items).map((item: any, i: number) =>
          typeof item === "string"
            ? {
                productId: item,
                sortOrder: i,
                badge: "",
                titleOverride: "",
                subtitleOverride: "",
                startsAt: null,
                endsAt: null,
              }
            : {
                productId: String(item.productId || ""),
                sortOrder: Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : i,
                badge: String(item.badge || ""),
                titleOverride: String(item.titleOverride || ""),
                subtitleOverride: String(item.subtitleOverride || ""),
                startsAt: item.startsAt || null,
                endsAt: item.endsAt || null,
              },
        );
        await adminApi("/admin/merchandising/collection-items", token, "POST", {
          collectionId: saved.id,
          items: parsed,
        });
      }
      toast.success("Collection saved");
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <AdminSplit
      title="Collections"
      help="Manual collections preserve editorial order and item-level schedules. Dynamic collections resolve through commercial search at request time, so they can power bestseller, genre, deal, launch, or personalized rails."
    >
      <FormCard title={x.id ? "Edit collection" : "New collection"}>
        <Two>
          <Field label="Title">
            <input value={x.title} onChange={(e) => setX({ ...x, title: val(e) })} />
          </Field>
          <Field label="Slug">
            <input
              value={x.slug}
              onChange={(e) =>
                setX({
                  ...x,
                  slug: val(e)
                    .toLowerCase()
                    .replace(/[^a-z0-9-]/g, "-"),
                })
              }
            />
          </Field>
        </Two>
        <Field label="Description">
          <textarea value={x.description} onChange={(e) => setX({ ...x, description: val(e) })} />
        </Field>
        <Two>
          <Field label="Mode">
            <select value={x.mode} onChange={(e) => setX({ ...x, mode: val(e) })}>
              <option>dynamic</option>
              <option>manual</option>
            </select>
          </Field>
          <Field label="Status">
            <select value={x.status} onChange={(e) => setX({ ...x, status: val(e) })}>
              <option>draft</option>
              <option>published</option>
              <option>archived</option>
            </select>
          </Field>
        </Two>
        <Two>
          <Field label="Territory">
            <input
              value={x.territoryCode}
              maxLength={2}
              onChange={(e) => setX({ ...x, territoryCode: val(e).toUpperCase() })}
              placeholder="Any"
            />
          </Field>
          <Field label="Language">
            <input
              value={x.languageCode}
              onChange={(e) => setX({ ...x, languageCode: val(e).toLowerCase() })}
              placeholder="Any"
            />
          </Field>
        </Two>
        <Two>
          <Field label="Starts at">
            <input
              type="datetime-local"
              value={(x.startsAt || "").replace(/Z$/, " ").trim().slice(0, 16)}
              onChange={(e) =>
                setX({
                  ...x,
                  startsAt: e.target.value ? new Date(e.target.value).toISOString() : "",
                })
              }
            />
          </Field>
          <Field label="Ends at">
            <input
              type="datetime-local"
              value={(x.endsAt || "").replace(/Z$/, " ").trim().slice(0, 16)}
              onChange={(e) =>
                setX({ ...x, endsAt: e.target.value ? new Date(e.target.value).toISOString() : "" })
              }
            />
          </Field>
        </Two>
        {x.mode === "dynamic" ? (
          <Field label="Search rule (JSON)">
            <textarea value={x.query} onChange={(e) => setX({ ...x, query: val(e) })} />
          </Field>
        ) : (
          <Field label="Editorial items (JSON)">
            <textarea
              className="staff-codearea"
              value={items}
              onChange={(e) => setItems(val(e))}
              placeholder='[{"productId":"prd_…","sortOrder":0,"badge":"Editor pick"}]'
            />
          </Field>
        )}
        <SaveButton onClick={save} />
      </FormCard>
      <Rows
        rows={rows}
        title={(r) => r.title}
        subtitle={(r) =>
          `${r.status} · ${r.mode} · ${r.slug}${r.territory_code ? ` · ${r.territory_code}` : ""}`
        }
        onEdit={edit}
      />
    </AdminSplit>
  );
}

function Experiments({
  token,
  rows,
  reload,
}: {
  token: string;
  rows: any[];
  reload: () => Promise<void>;
}) {
  const [x, setX] = useState<any>({
    experimentKey: "",
    name: "",
    status: "draft",
    variants: '[{"key":"control","weight":50},{"key":"variant-b","weight":50}]',
    startsAt: "",
    endsAt: "",
  });
  const edit = (r: any) =>
    setX({
      id: r.id,
      experimentKey: r.experiment_key,
      name: r.name,
      status: r.status,
      variants: r.variants_json || "[]",
      startsAt: r.starts_at || "",
      endsAt: r.ends_at || "",
    });
  const save = async () => {
    try {
      await adminApi("/admin/merchandising/experiment", token, "POST", {
        ...x,
        variants: jsonArray(x.variants),
        startsAt: x.startsAt || null,
        endsAt: x.endsAt || null,
      });
      toast.success("Experiment saved");
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <AdminSplit
      title="Experiments"
      help="Visitor bucketing is deterministic, so the same person stays in the same weighted variant. Placements can target one experiment variant without changing storefront code."
    >
      <FormCard title={x.id ? "Edit experiment" : "New experiment"}>
        <Two>
          <Field label="Name">
            <input value={x.name} onChange={(e) => setX({ ...x, name: val(e) })} />
          </Field>
          <Field label="Key">
            <input
              value={x.experimentKey}
              onChange={(e) =>
                setX({
                  ...x,
                  experimentKey: val(e)
                    .toLowerCase()
                    .replace(/[^a-z0-9-]/g, "-"),
                })
              }
            />
          </Field>
        </Two>
        <Field label="Status">
          <select value={x.status} onChange={(e) => setX({ ...x, status: val(e) })}>
            <option>draft</option>
            <option>published</option>
            <option>paused</option>
            <option>completed</option>
          </select>
        </Field>
        <Two>
          <Field label="Starts at">
            <input
              type="datetime-local"
              value={(x.startsAt || "").replace(/Z$/, " ").trim().slice(0, 16)}
              onChange={(e) =>
                setX({
                  ...x,
                  startsAt: e.target.value ? new Date(e.target.value).toISOString() : "",
                })
              }
            />
          </Field>
          <Field label="Ends at">
            <input
              type="datetime-local"
              value={(x.endsAt || "").replace(/Z$/, " ").trim().slice(0, 16)}
              onChange={(e) =>
                setX({ ...x, endsAt: e.target.value ? new Date(e.target.value).toISOString() : "" })
              }
            />
          </Field>
        </Two>
        <Field label="Weighted variants (JSON)">
          <textarea value={x.variants} onChange={(e) => setX({ ...x, variants: val(e) })} />
        </Field>
        <SaveButton onClick={save} />
      </FormCard>
      <Rows
        rows={rows}
        title={(r) => r.name}
        subtitle={(r) => `${r.status} · ${r.experiment_key}`}
        onEdit={edit}
      />
    </AdminSplit>
  );
}

function Taxonomy({
  token,
  data,
  reload,
}: {
  token: string;
  data: any;
  reload: () => Promise<void>;
}) {
  const [node, setNode] = useState<any>({
    name: "",
    slug: "",
    parentId: "",
    description: "",
    sortOrder: 0,
    visible: true,
    featured: false,
    seoTitle: "",
    seoDescription: "",
  });
  const [mapping, setMapping] = useState<any>({
    taxonomyNodeId: "",
    sourceScheme: "*",
    sourceValue: "",
    matchMode: "contains",
    priority: 0,
    active: true,
  });
  const [manual, setManual] = useState<any>({ editionId: "", taxonomyNodeIds: [] as string[] });
  const edit = (r: any) =>
    setNode({
      id: r.id,
      name: r.name,
      slug: r.slug,
      parentId: r.parent_id || "",
      description: r.description || "",
      sortOrder: r.sort_order,
      visible: !!r.visible,
      featured: !!r.featured,
      seoTitle: r.seo_title || "",
      seoDescription: r.seo_description || "",
    });
  const saveNode = async () => {
    try {
      await adminApi("/admin/taxonomy/node", token, "POST", {
        ...node,
        parentId: node.parentId || null,
        sortOrder: Number(node.sortOrder),
      });
      toast.success("Category saved");
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const saveMap = async () => {
    try {
      await adminApi("/admin/taxonomy/mapping", token, "POST", {
        ...mapping,
        priority: Number(mapping.priority),
      });
      toast.success("Mapping saved · reclassifying catalog");
      let after = "";
      for (let i = 0; i < 1000; i++) {
        const r: any = await adminApi("/admin/taxonomy/sync", token, "POST", {
          limit: 500,
          afterEditionId: after,
        });
        if (!r.nextAfter) break;
        after = r.nextAfter;
      }
      toast.success("Retail taxonomy is up to date");
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const saveManual = async () => {
    try {
      await adminApi("/admin/taxonomy/manual", token, "POST", manual);
      toast.success("Editorial taxonomy override saved");
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const sync = async () => {
    try {
      let after = "";
      let total = 0;
      for (let i = 0; i < 1000; i++) {
        const r: any = await adminApi("/admin/taxonomy/sync", token, "POST", {
          limit: 500,
          afterEditionId: after,
        });
        total += r.processed;
        if (!r.nextAfter) break;
        after = r.nextAfter;
      }
      toast.success(`Reclassified ${total} editions`);
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <div>
      <div className="staff-section-heading">
        <div>
          <h2>Retail taxonomy</h2>
          <p>Cove-owned hierarchy, independent of source metadata.</p>
        </div>
        <button className="button outline" onClick={sync}>
          <RefreshCcw size={15} />
          Reclassify catalog
        </button>
      </div>
      <div className="staff-three">
        <FormCard title={node.id ? "Edit category" : "New category"}>
          <Field label="Name">
            <input value={node.name} onChange={(e) => setNode({ ...node, name: val(e) })} />
          </Field>
          <Field label="Slug">
            <input
              value={node.slug}
              onChange={(e) =>
                setNode({
                  ...node,
                  slug: val(e)
                    .toLowerCase()
                    .replace(/[^a-z0-9-]/g, "-"),
                })
              }
            />
          </Field>
          <Field label="Parent">
            <select value={node.parentId} onChange={(e) => setNode({ ...node, parentId: val(e) })}>
              <option value="">Root</option>
              {data.nodes
                .filter((r: any) => r.id !== node.id)
                .map((r: any) => (
                  <option key={r.id} value={r.id}>
                    {r.path}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Description">
            <textarea
              value={node.description}
              onChange={(e) => setNode({ ...node, description: val(e) })}
            />
          </Field>
          <Two>
            <Field label="SEO title">
              <input
                value={node.seoTitle}
                onChange={(e) => setNode({ ...node, seoTitle: val(e) })}
              />
            </Field>
            <Field label="SEO description">
              <input
                value={node.seoDescription}
                onChange={(e) => setNode({ ...node, seoDescription: val(e) })}
              />
            </Field>
          </Two>
          <Two>
            <label className="staff-check">
              <input
                type="checkbox"
                checked={node.visible}
                onChange={(e) => setNode({ ...node, visible: e.target.checked })}
              />
              Visible
            </label>
            <label className="staff-check">
              <input
                type="checkbox"
                checked={node.featured}
                onChange={(e) => setNode({ ...node, featured: e.target.checked })}
              />
              Featured
            </label>
          </Two>
          <SaveButton onClick={saveNode} />
        </FormCard>
        <FormCard title="Source mapping rule">
          <Field label="Cove category">
            <select
              value={mapping.taxonomyNodeId}
              onChange={(e) => setMapping({ ...mapping, taxonomyNodeId: val(e) })}
            >
              <option value="">Choose…</option>
              {data.nodes.map((r: any) => (
                <option key={r.id} value={r.id}>
                  {r.path}
                </option>
              ))}
            </select>
          </Field>
          <Two>
            <Field label="Source scheme">
              <input
                value={mapping.sourceScheme}
                onChange={(e) => setMapping({ ...mapping, sourceScheme: val(e) })}
              />
            </Field>
            <Field label="Match mode">
              <select
                value={mapping.matchMode}
                onChange={(e) => setMapping({ ...mapping, matchMode: val(e) })}
              >
                <option>contains</option>
                <option>prefix</option>
                <option>exact</option>
              </select>
            </Field>
          </Two>
          <Field label="Source value">
            <input
              value={mapping.sourceValue}
              onChange={(e) => setMapping({ ...mapping, sourceValue: val(e) })}
            />
          </Field>
          <Two>
            <Field label="Priority">
              <input
                type="number"
                value={mapping.priority}
                onChange={(e) => setMapping({ ...mapping, priority: val(e) })}
              />
            </Field>
            <label className="staff-check">
              <input
                type="checkbox"
                checked={mapping.active}
                onChange={(e) => setMapping({ ...mapping, active: e.target.checked })}
              />
              Active
            </label>
          </Two>
          <SaveButton onClick={saveMap} />
        </FormCard>
        <Rows
          rows={data.nodes}
          title={(r) => r.name}
          subtitle={(r) =>
            `${r.path} · ${r.visible ? "visible" : "hidden"}${r.featured ? " · featured" : ""}`
          }
          onEdit={edit}
        />
      </div>
      <div className="staff-split">
        <FormCard title="Manual edition classification">
          <Field label="Edition ID">
            <input
              value={manual.editionId}
              onChange={(e) => setManual({ ...manual, editionId: val(e) })}
              placeholder="edition_…"
            />
          </Field>
          <Field label="Cove categories">
            <select
              multiple
              value={manual.taxonomyNodeIds}
              onChange={(e) =>
                setManual({
                  ...manual,
                  taxonomyNodeIds: Array.from(
                    e.currentTarget.selectedOptions as HTMLCollectionOf<HTMLOptionElement>,
                  ).map((o) => o.value),
                })
              }
            >
              {data.nodes.map((r: any) => (
                <option key={r.id} value={r.id}>
                  {r.path}
                </option>
              ))}
            </select>
          </Field>
          <p className="staff-help">
            Manual classifications survive supplier refreshes and are combined with mapped parent
            categories.
          </p>
          <SaveButton onClick={saveManual} />
        </FormCard>
        <div className="staff-list">
          {(data.manualAssignments || []).map((r: any) => (
            <button
              className="staff-list-row"
              key={r.edition_id}
              onClick={() =>
                setManual({
                  editionId: r.edition_id,
                  taxonomyNodeIds: String(r.taxonomy_node_ids || "")
                    .split(",")
                    .filter(Boolean),
                })
              }
            >
              <strong>{r.edition_id}</strong>
              <small>{r.taxonomy_paths}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Pages({
  token,
  rows,
  reload,
}: {
  token: string;
  rows: any[];
  reload: () => Promise<void>;
}) {
  const [x, setX] = useState<any>({
    path: "/campaign/",
    pageType: "campaign",
    title: "",
    heading: "",
    description: "",
    eyebrow: "",
    seoTitle: "",
    seoDescription: "",
    query: "{}",
    status: "draft",
    territoryCode: "",
    languageCode: "",
    startsAt: "",
    endsAt: "",
    noindex: false,
  });
  const edit = (r: any) =>
    setX({
      id: r.id,
      path: r.path,
      pageType: r.page_type,
      title: r.title,
      heading: r.heading,
      description: r.description,
      eyebrow: r.eyebrow,
      seoTitle: r.seo_title,
      seoDescription: r.seo_description,
      query: r.query_json || "{}",
      status: r.status,
      territoryCode: r.territory_code || "",
      languageCode: r.language_code || "",
      startsAt: r.starts_at || "",
      endsAt: r.ends_at || "",
      noindex: !!r.noindex,
    });
  const save = async () => {
    try {
      await adminApi("/admin/storefront/page", token, "POST", {
        ...x,
        query: jsonObject(x.query),
        territoryCode: x.territoryCode || null,
        languageCode: x.languageCode || null,
        startsAt: x.startsAt || null,
        endsAt: x.endsAt || null,
      });
      toast.success("Landing page saved");
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <AdminSplit
      title="Landing pages"
      help="Publish durable campaign/browse URLs with their own SEO copy and preconfigured search filters. Core category URLs under /ebooks are generated from the taxonomy."
    >
      <FormCard title={x.id ? "Edit page" : "New landing page"}>
        <Two>
          <Field label="Path">
            <input value={x.path} onChange={(e) => setX({ ...x, path: val(e) })} />
          </Field>
          <Field label="Status">
            <select value={x.status} onChange={(e) => setX({ ...x, status: val(e) })}>
              <option>draft</option>
              <option>published</option>
              <option>archived</option>
            </select>
          </Field>
        </Two>
        <Two>
          <Field label="Title">
            <input value={x.title} onChange={(e) => setX({ ...x, title: val(e) })} />
          </Field>
          <Field label="Eyebrow">
            <input value={x.eyebrow} onChange={(e) => setX({ ...x, eyebrow: val(e) })} />
          </Field>
        </Two>
        <Field label="Heading">
          <input value={x.heading} onChange={(e) => setX({ ...x, heading: val(e) })} />
        </Field>
        <Field label="Description">
          <textarea value={x.description} onChange={(e) => setX({ ...x, description: val(e) })} />
        </Field>
        <Field label="Search preset (JSON)">
          <textarea
            value={x.query}
            onChange={(e) => setX({ ...x, query: val(e) })}
            placeholder='{"taxonomy":["fiction/fantasy"],"sort":"popular"}'
          />
        </Field>
        <Two>
          <Field label="Territory">
            <input
              value={x.territoryCode}
              maxLength={2}
              onChange={(e) => setX({ ...x, territoryCode: val(e).toUpperCase() })}
              placeholder="Any"
            />
          </Field>
          <Field label="Language">
            <input
              value={x.languageCode}
              onChange={(e) => setX({ ...x, languageCode: val(e).toLowerCase() })}
              placeholder="Any"
            />
          </Field>
        </Two>
        <Two>
          <Field label="Starts at">
            <input
              type="datetime-local"
              value={(x.startsAt || "").replace(/Z$/, " ").trim().slice(0, 16)}
              onChange={(e) =>
                setX({
                  ...x,
                  startsAt: e.target.value ? new Date(e.target.value).toISOString() : "",
                })
              }
            />
          </Field>
          <Field label="Ends at">
            <input
              type="datetime-local"
              value={(x.endsAt || "").replace(/Z$/, " ").trim().slice(0, 16)}
              onChange={(e) =>
                setX({ ...x, endsAt: e.target.value ? new Date(e.target.value).toISOString() : "" })
              }
            />
          </Field>
        </Two>
        <Two>
          <Field label="SEO title">
            <input value={x.seoTitle} onChange={(e) => setX({ ...x, seoTitle: val(e) })} />
          </Field>
          <Field label="SEO description">
            <input
              value={x.seoDescription}
              onChange={(e) => setX({ ...x, seoDescription: val(e) })}
            />
          </Field>
        </Two>
        <label className="staff-check">
          <input
            type="checkbox"
            checked={x.noindex}
            onChange={(e) => setX({ ...x, noindex: e.target.checked })}
          />
          Noindex this page
        </label>
        <SaveButton onClick={save} />
      </FormCard>
      <Rows
        rows={rows}
        title={(r) => r.title}
        subtitle={(r) => `${r.path} · ${r.status}`}
        onEdit={edit}
      />
    </AdminSplit>
  );
}

function Analytics({ data }: { data: Snapshot }) {
  const totals = useMemo(
    () =>
      data.merch.analytics.reduce(
        (a: any, r: any) => ({
          impressions: a.impressions + Number(r.impressions || 0),
          clicks: a.clicks + Number(r.clicks || 0),
        }),
        { impressions: 0, clicks: 0 },
      ),
    [data],
  );
  return (
    <div>
      <div className="staff-section-heading">
        <div>
          <h2>Merchandising performance</h2>
          <p>Thirty-day server-side placement impressions and clicks.</p>
        </div>
      </div>
      <div className="staff-kpis">
        <Kpi label="Impressions" value={totals.impressions.toLocaleString()} />
        <Kpi label="Clicks" value={totals.clicks.toLocaleString()} />
        <Kpi
          label="CTR"
          value={
            totals.impressions ? `${((100 * totals.clicks) / totals.impressions).toFixed(2)}%` : "—"
          }
        />
        <Kpi
          label="Active campaigns"
          value={String(data.merch.campaigns.filter((x: any) => x.status === "published").length)}
        />
      </div>
      <div className="staff-table">
        {data.merch.analytics.map((r: any) => (
          <div className="staff-row" key={r.placement_id}>
            <div>
              <strong>{r.slot_key}</strong>
              <small>{r.campaign_name}</small>
            </div>
            <span>{Number(r.impressions || 0).toLocaleString()} impressions</span>
            <span>{Number(r.clicks || 0).toLocaleString()} clicks</span>
            <span>{(Number(r.ctr || 0) * 100).toFixed(2)}% CTR</span>
            <span>
              {Math.round(Number(r.avg_latency_ms || 0))} ms ·{" "}
              {Math.round(Number(r.avg_candidates || 0))} candidates
            </span>
          </div>
        ))}
      </div>
      {data.merch.experimentAnalytics?.length > 0 && (
        <>
          <h3 className="staff-audit-title">Experiment variants · last 30 days</h3>
          <div className="staff-table">
            {data.merch.experimentAnalytics.map((r: any) => (
              <div className="staff-row" key={`${r.experiment_id}:${r.variant || "unassigned"}`}>
                <div>
                  <strong>{r.experiment_name}</strong>
                  <small>{r.variant || "unassigned"}</small>
                </div>
                <span>{Number(r.unique_viewers || 0).toLocaleString()} viewers</span>
                <span>{Number(r.impressions || 0).toLocaleString()} impressions</span>
                <span>
                  {Number(r.clicks || 0).toLocaleString()} clicks ·{" "}
                  {(Number(r.ctr || 0) * 100).toFixed(2)}% CTR
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      <h3 className="staff-audit-title">Recent CMS audit</h3>
      <div className="staff-table">
        {[...data.merch.audit, ...data.taxonomy.audit]
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
          .slice(0, 50)
          .map((r: any) => (
            <div className="staff-row" key={r.id}>
              <div>
                <strong>
                  {r.action} · {r.entity_type}
                </strong>
                <small>{r.entity_id}</small>
              </div>
              <span>{new Date(r.created_at).toLocaleString()}</span>
            </div>
          ))}
      </div>
    </div>
  );
}

function SecurityOperations({ token }: { token: string }) {
  const [data, setData] = useState<any | null>(null),
    [busy, setBusy] = useState("");
  const [incident, setIncident] = useState({ severity: "sev3", title: "", customerImpact: "" });
  const [edge, setEdge] = useState({
    environment: "production",
    provider: "cloudflare",
    wafMode: "block",
    managedRulesEnabled: true,
    botManagementMode: "challenge",
    ddosManaged: true,
    rateLimitPolicyRef: "",
    configReference: "",
    evidenceReference: "",
  });
  async function load() {
    setBusy("load");
    try {
      setData(await adminApi<any>("/admin/security/status", token));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  useEffect(() => {
    void load();
  }, [token]);
  async function declare() {
    setBusy("incident");
    try {
      await adminApi("/admin/security/incident", token, "POST", incident);
      toast.success("Security incident declared");
      setIncident({ ...incident, title: "", customerImpact: "" });
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  async function verifyEdge() {
    setBusy("edge");
    try {
      await adminApi("/admin/security/edge-control", token, "POST", edge);
      toast.success("Edge security evidence saved");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  if (!data)
    return (
      <div className="staff-auth">
        <ShieldCheck size={34} />
        <h2>Security program</h2>
        <p>
          Security operations require the <code>security.read</code> permission and an AAL2 staff
          session.
        </p>
        <button className="button outline" onClick={load}>
          Retry
        </button>
      </div>
    );
  const openThreats = (data.threats || []).filter((x: any) => x.status === "open"),
    openFindings = (data.findings || []).filter((x: any) =>
      ["open", "triaged", "accepted"].includes(x.status),
    ),
    openIncidents = (data.incidents || []).filter(
      (x: any) => !["resolved", "postmortem"].includes(x.status),
    ),
    dueSecrets = (data.secrets || []).filter(
      (x: any) =>
        x.status === "rotation_due" ||
        (x.next_rotation_at && x.next_rotation_at < new Date().toISOString()),
    );
  return (
    <div className="staff-section">
      <div className="staff-section-head">
        <div>
          <span className="small-label">THREATS · SUPPLY CHAIN · EDGE · INCIDENTS</span>
          <h2>Security program</h2>
          <p>
            Evidence-backed controls. Production WAF/DDoS, scans, secrets, build provenance,
            pentests, malware quarantine, and incident response are tracked here instead of as
            deployment folklore.
          </p>
        </div>
        <button className="button outline" onClick={load} disabled={!!busy}>
          <RefreshCcw size={15} />
          Refresh
        </button>
      </div>
      <div className="staff-stats">
        <Metric label="Open threats" value={openThreats.length} />
        <Metric label="Open findings" value={openFindings.length} />
        <Metric label="Open incidents" value={openIncidents.length} />
        <Metric label="Rotation due" value={dueSecrets.length} />
      </div>
      <div className="staff-grid two-col">
        <FormCard title="Verify edge protection">
          <Two>
            <Field label="Environment">
              <select
                value={edge.environment}
                onChange={(e) => setEdge({ ...edge, environment: val(e) })}
              >
                <option>production</option>
                <option>staging</option>
              </select>
            </Field>
            <Field label="Provider">
              <input
                value={edge.provider}
                onChange={(e) => setEdge({ ...edge, provider: val(e) })}
              />
            </Field>
          </Two>
          <Two>
            <Field label="WAF">
              <select value={edge.wafMode} onChange={(e) => setEdge({ ...edge, wafMode: val(e) })}>
                <option>block</option>
                <option>monitor</option>
                <option>off</option>
              </select>
            </Field>
            <Field label="Bot policy">
              <select
                value={edge.botManagementMode}
                onChange={(e) => setEdge({ ...edge, botManagementMode: val(e) })}
              >
                <option>challenge</option>
                <option>block</option>
                <option>monitor</option>
                <option>off</option>
              </select>
            </Field>
          </Two>
          <Field label="Config reference">
            <input
              value={edge.configReference}
              onChange={(e) => setEdge({ ...edge, configReference: val(e) })}
              placeholder="provider policy/dashboard reference"
            />
          </Field>
          <Field label="Verification evidence">
            <input
              value={edge.evidenceReference}
              onChange={(e) => setEdge({ ...edge, evidenceReference: val(e) })}
              placeholder="immutable report/artifact reference"
            />
          </Field>
          <button className="button gold" onClick={verifyEdge} disabled={!!busy}>
            Save verified control
          </button>
        </FormCard>
        <FormCard title="Declare incident">
          <Two>
            <Field label="Severity">
              <select
                value={incident.severity}
                onChange={(e) => setIncident({ ...incident, severity: val(e) })}
              >
                <option>sev1</option>
                <option>sev2</option>
                <option>sev3</option>
                <option>sev4</option>
              </select>
            </Field>
            <Field label="Title">
              <input
                value={incident.title}
                onChange={(e) => setIncident({ ...incident, title: val(e) })}
              />
            </Field>
          </Two>
          <Field label="Known customer impact">
            <textarea
              value={incident.customerImpact}
              onChange={(e) => setIncident({ ...incident, customerImpact: val(e) })}
            />
          </Field>
          <button className="button gold" onClick={declare} disabled={!!busy || !incident.title}>
            Declare incident
          </button>
        </FormCard>
      </div>
      <h3 className="staff-audit-title">Highest-risk open threats</h3>
      <div className="staff-table">
        {openThreats.slice(0, 20).map((r: any) => (
          <div className="staff-row" key={r.id}>
            <div>
              <strong>{r.title}</strong>
              <small>
                {r.category} · {r.owner_team}
              </small>
            </div>
            <span>risk {r.risk_score}/25</span>
            <span>{r.treatment}</span>
          </div>
        ))}
      </div>
      <h3 className="staff-audit-title">Open security findings</h3>
      <div className="staff-table">
        {openFindings.slice(0, 30).map((r: any) => (
          <div className="staff-row" key={r.id}>
            <div>
              <strong>{r.title}</strong>
              <small>{r.component || r.category}</small>
            </div>
            <span>{r.severity}</span>
            <span>{r.due_at ? new Date(r.due_at).toLocaleDateString() : "triage"}</span>
          </div>
        ))}
      </div>
      <h3 className="staff-audit-title">Recent malware / supply-chain scans</h3>
      <div className="staff-table">
        {(data.scans || []).slice(0, 30).map((r: any) => (
          <div className="staff-row" key={r.id}>
            <div>
              <strong>
                {r.scan_type} · {r.target_type}
              </strong>
              <small>
                {r.scanner} {r.scanner_version || ""}
              </small>
            </div>
            <span>{r.status}</span>
            <span>{new Date(r.created_at).toLocaleString()}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function AdminSplit({
  title,
  help,
  children,
}: {
  title: string;
  help: string;
  children: ReactNode;
}) {
  return (
    <div>
      <div className="staff-section-heading">
        <div>
          <h2>{title}</h2>
          <p>{help}</p>
        </div>
      </div>
      <div className="staff-split">{children}</div>
    </div>
  );
}
function FormCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="staff-form">
      <h3>{title}</h3>
      {children}
    </section>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="staff-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
function Two({ children }: { children: ReactNode }) {
  return <div className="staff-two">{children}</div>;
}
function SaveButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="button gold" onClick={onClick}>
      <Save size={15} />
      Save
    </button>
  );
}
function Rows({
  rows,
  title,
  subtitle,
  onEdit,
}: {
  rows: any[];
  title: (r: any) => string;
  subtitle: (r: any) => string;
  onEdit: (r: any) => void;
}) {
  return (
    <div className="staff-list">
      {rows.map((r: any) => (
        <button className="staff-list-row" key={r.id} onClick={() => onEdit(r)}>
          <strong>{title(r)}</strong>
          <small>{subtitle(r)}</small>
        </button>
      ))}
    </div>
  );
}
function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="staff-kpi">
      <small>{label}</small>
      <strong>{value}</strong>
    </div>
  );
}
