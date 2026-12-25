import { canonicalAppOrigin, type NativeAppEnv } from "./native-app-api";

/**
 * Reads a territory's rights clock from the owner. The edge page cache keys
 * every entry by it, and the full app checks it itself before using data the
 * edge hands over (see edge-data.server.ts). null means "do not cache".
 */
export type RightsClockEnv = NativeAppEnv & { COVE_SHELF_AUTHORITY?: unknown };
type EdgePageCacheEnv = RightsClockEnv;
type ClockBody = { cacheable?: unknown; territory?: unknown; clock?: unknown; primaryMs?: unknown };
const OWNER_OBJECT = "cove-staged-legal-global-v1";

function validClock(body: ClockBody | null, country: string) {
  return !!body &&
    body.cacheable === true &&
    body.territory === country &&
    typeof body.clock === "string" &&
    /^[a-f0-9]{32}$/.test(body.clock)
    ? body.clock
    : null;
}

/**
 * The owner object's direct read: no owner Worker start on the way. Returns
 * undefined only when the live owner predates the method (rolling release),
 * so the caller falls back to the HTTP route.
 */
async function directRightsClock(
  env: EdgePageCacheEnv,
  country: string,
  trace?: string[],
): Promise<string | null | undefined> {
  const binding = env.COVE_SHELF_AUTHORITY as
    | { getByName?(name: string): { storefrontRightsClockV1(t: string): Promise<unknown> } }
    | undefined;
  if (typeof binding?.getByName !== "function") return undefined;
  const started = performance.now();
  try {
    const body = (await binding
      .getByName(OWNER_OBJECT)
      .storefrontRightsClockV1(country)) as ClockBody | null;
    trace?.push(`cove_clock_direct;dur=${(performance.now() - started).toFixed(1)}`);
    if (typeof body?.primaryMs === "number" && Number.isFinite(body.primaryMs))
      trace?.push(`cove_clock_primary;dur=${body.primaryMs.toFixed(1)}`);
    return validClock(body, country);
  } catch (error) {
    if (
      error instanceof TypeError &&
      error.message === 'The RPC receiver does not implement the method "storefrontRightsClockV1".'
    )
      return undefined;
    return null;
  }
}

export async function rightsClock(
  env: EdgePageCacheEnv,
  client: { country: string; ip: string },
  signal: AbortSignal | null,
  trace?: string[],
): Promise<string | null> {
  const direct = await directRightsClock(env, client.country, trace);
  if (direct !== undefined) return direct;
  try {
    const response = await env.COVE_FRONTEND_OWNER!.fetch(
      new Request(canonicalAppOrigin + "/api/fore/storefront/rights-clock", {
        headers: {
          accept: "application/json",
          "x-cove-client-country": client.country,
          "x-cove-client-ip": client.ip,
          "cf-connecting-ip": client.ip,
          "cf-ipcountry": client.country,
        },
        ...(signal ? { signal } : {}),
      }),
    );
    // Only the owner's own numeric clock timings are passed on.
    for (const entry of (response.headers.get("server-timing") || "").split(","))
      if (/^cove_clock_[a-z]+;dur=[0-9.]{1,12}$/.test(entry.trim())) trace?.push(entry.trim());
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const body = (await response.json()) as {
      cacheable?: unknown;
      territory?: unknown;
      clock?: unknown;
    };
    return body.cacheable === true &&
      body.territory === client.country &&
      typeof body.clock === "string" &&
      /^[a-f0-9]{32}$/.test(body.clock)
      ? body.clock
      : null;
  } catch {
    return null;
  }
}
