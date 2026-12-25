/**
 * Real-user page speed: Core Web Vitals from visitors' own browsers.
 *
 * The edge adds a small inline script to every HTML page. When the page is
 * hidden it sends one beacon per page view: the page type (named by the edge,
 * not read from the address), navigation type, connection class, a phone or
 * desktop width class, and five timings. Nothing identifies a visitor: no
 * cookie, storage, address, user agent or IP is sent or kept, and browsers
 * that send Global Privacy Control or Do Not Track send nothing. The edge
 * adds the visitor's country and this release, and writes one Analytics
 * Engine data point (scripts/performance/web-vitals-report.mjs reads them).
 */
import { shelfSource } from "./shelf-version";

export const webVitalsPath = "/__cove/vitals";
const KINDS = ["home", "book", "category", "author", "list", "other"] as const;
export type WebVitalsKind = (typeof KINDS)[number];
const NAVIGATIONS = ["navigate", "reload", "back_forward", "prerender", "other"];
const CONNECTIONS = ["slow-2g", "2g", "3g", "4g", ""];
const METRICS = ["lcp", "cls", "inp", "fcp", "ttfb"] as const;

const INLINE_SCRIPT_CHAR_MAP: Record<string, string> = {
  "<": "\\u003C",
  ">": "\\u003E",
  "/": "\\u002F",
  "\\": "\\\\",
  "\b": "\\b",
  "\f": "\\f",
  "\n": "\\n",
  "\r": "\\r",
  "\t": "\\t",
  "\0": "\\0",
  "\u2028": "\\u2028",
  "\u2029": "\\u2029",
};

function escapeForInlineScript(value: string): string {
  return value.replace(/[<>\/\\\b\f\n\r\t\0\u2028\u2029]/g, (ch) => INLINE_SCRIPT_CHAR_MAP[ch] || ch);
}

/** The page's beacon script; `kind` is one of the fixed page types. */
export function webVitalsScript(kind: WebVitalsKind) {
  return `<script>(function(){try{var n=navigator,w=window,p=w.performance;if(n.globalPrivacyControl||n.doNotTrack==="1"||w.doNotTrack==="1"||!w.PerformanceObserver||!n.sendBeacon||!p)return;var m={},s=0,nav=p.getEntriesByType("navigation")[0],a=(nav&&nav.activationStart)||0,t=document.prerendering||a>0?"prerender":nav?nav.type:"other";function o(y,f,x){try{var q=new PerformanceObserver(function(l){l.getEntries().forEach(f)});x=x||{};x.type=y;x.buffered=true;q.observe(x)}catch(e){}}function r(v){return Math.max(0,v-a)}o("paint",function(e){if(e.name==="first-contentful-paint")m.fcp=r(e.startTime)});o("largest-contentful-paint",function(e){m.lcp=r(e.startTime)});var c=0,v=0,f=0,l=0;o("layout-shift",function(e){if(e.hadRecentInput)return;if(v&&e.startTime-l<1e3&&e.startTime-f<5e3)v+=e.value;else{v=e.value;f=e.startTime}l=e.startTime;if(v>c)c=v;m.cls=c});o("event",function(e){if(e.interactionId&&!(e.duration<=m.inp))m.inp=e.duration},{durationThreshold:40});if(nav)m.ttfb=r(nav.responseStart);function send(){if(s)return;s=1;var k=n.connection&&n.connection.effectiveType||"";n.sendBeacon(${escapeForInlineScript(JSON.stringify(webVitalsPath))},JSON.stringify({k:${escapeForInlineScript(JSON.stringify(kind))},t:t,c:k,d:w.innerWidth<768?"m":"d",m:m}))}document.addEventListener("visibilitychange",function(){if(document.visibilityState==="hidden")send()});w.addEventListener("pagehide",send)}catch(e){}})();</script>`;
}

type Rewriter = {
  on(
    selector: string,
    handler: {
      element(element: { append(content: string, options: { html: boolean }): unknown }): void;
    },
  ): Rewriter;
  transform(response: Response): Response;
};

/** Adds the beacon to a successful HTML page; anything else is unchanged. */
export function withWebVitals(response: Response, kind: WebVitalsKind): Response {
  const HTMLRewriter = (globalThis as { HTMLRewriter?: new () => Rewriter }).HTMLRewriter;
  if (
    !HTMLRewriter ||
    response.status !== 200 ||
    !(response.headers.get("content-type") || "").startsWith("text/html")
  )
    return response;
  return new HTMLRewriter()
    .on("body", {
      element(body) {
        body.append(webVitalsScript(kind), { html: true });
      },
    })
    .transform(response);
}

type Env = {
  COVE_WEB_VITALS?: {
    writeDataPoint(point: { indexes: string[]; blobs: string[]; doubles: number[] }): void;
  };
  COVE_STOREFRONT_READ_LIMITER?: { limit(input: { key: string }): Promise<{ success: boolean }> };
};

/** The beacon's data point, or null for anything that is not a valid beacon. */
export function webVitalsPoint(raw: string, country: string) {
  if (raw.length > 1024) return null;
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return null;
  }
  const b = body as { k?: unknown; t?: unknown; c?: unknown; d?: unknown; m?: unknown };
  if (
    !b ||
    typeof b !== "object" ||
    Object.keys(b).sort().join() !== "c,d,k,m,t" ||
    !KINDS.includes(b.k as WebVitalsKind) ||
    !NAVIGATIONS.includes(b.t as string) ||
    !CONNECTIONS.includes(b.c as string) ||
    !["m", "d"].includes(b.d as string) ||
    !b.m ||
    typeof b.m !== "object" ||
    Object.keys(b.m).some((key) => !(METRICS as readonly string[]).includes(key))
  )
    return null;
  const metrics = b.m as Record<string, unknown>;
  const doubles: number[] = [];
  for (const name of METRICS) {
    const value = metrics[name];
    if (value === undefined) {
      doubles.push(-1);
      continue;
    }
    const max = name === "cls" ? 100 : 120_000;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max)
      return null;
    doubles.push(Math.round(value * (name === "cls" ? 10_000 : 1)) / (name === "cls" ? 10_000 : 1));
  }
  if (doubles.every((value) => value < 0)) return null;
  return {
    indexes: [b.k as string],
    blobs: [b.k as string, b.t as string, b.c as string, b.d as string, country, shelfSource],
    doubles,
  };
}

/** Records one beacon; always answers 204 so a page never retries. */
export async function recordWebVitals(
  request: Request,
  env: Env,
  client: { country: string; ip: string },
): Promise<Response> {
  const done = () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  const origin = request.headers.get("origin");
  if (!env.COVE_WEB_VITALS || (origin && origin !== new URL(request.url).origin)) return done();
  const length = Number(request.headers.get("content-length") || "0");
  if (length > 1024) return done();
  const verdict = await env.COVE_STOREFRONT_READ_LIMITER?.limit({
    key: "vitals:ip:" + client.ip,
  }).catch(() => null);
  if (verdict?.success !== true) return done();
  const point = webVitalsPoint((await request.text()).slice(0, 1025), client.country);
  if (point) env.COVE_WEB_VITALS.writeDataPoint(point);
  return done();
}
