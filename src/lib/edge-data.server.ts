import {
  decodeEdgeData,
  EDGE_DATA_HEADER,
  edgeDataComplete,
  edgeDataPath,
  type EdgeDataEntry,
} from "./edge-page-cache";
import { rightsClock, type RightsClockEnv } from "./rights-clock-reader";
import type { NativeAppEnv } from "./native-app-api";

/**
 * Data the edge handed over with a page render (see withEdgeData), used only
 * after this Worker has read the territory's rights clock itself and found the
 * very clock the data was stored under. Anything else, or any doubt, means the
 * caller reads from the owner as usual.
 *
 * The clock is read here, not taken from the edge: a hand-over can never make
 * data from an older clock usable. A reading is reused for at most
 * CLOCK_REUSE_MS, so data is used only under a clock read that recently.
 */
const CLOCK_REUSE_MS = 5_000;
const readings = new Map<string, { clock: string | null; at: number }>();
const reads = new Map<string, Promise<string | null>>();
const parsed = new WeakMap<Request, EdgeDataEntry[]>();

/** For tests: forget remembered clock readings. */
export function forgetEdgeDataClocks() {
  readings.clear();
  reads.clear();
}

type Env = RightsClockEnv & Pick<NativeAppEnv, "COVE_NATIVE_CLIENT">;

async function ownClock(env: Env, client: { country: string; ip: string }) {
  const known = readings.get(client.country);
  if (known && Date.now() - known.at < CLOCK_REUSE_MS) return known.clock;
  let read = reads.get(client.country);
  if (!read) {
    const at = Date.now();
    read = rightsClock(env, client, null)
      .catch(() => null)
      .then((clock) => {
        readings.set(client.country, { clock, at });
        return clock;
      })
      .finally(() => reads.delete(client.country));
    reads.set(client.country, read);
  }
  return read;
}

/**
 * The parsed JSON the edge handed over for this read, or undefined. `path` is
 * the read as the page makes it (for example /api/fore/books/84/presentation).
 */
export async function trustedEdgeData(
  request: Request,
  env: Env,
  path: string,
): Promise<unknown | undefined> {
  if (!request.headers.has(EDGE_DATA_HEADER)) return undefined;
  const client = env.COVE_NATIVE_CLIENT;
  if (!client) return undefined;
  let entries = parsed.get(request);
  if (!entries) {
    entries = decodeEdgeData(request.headers.get(EDGE_DATA_HEADER));
    parsed.set(request, entries);
  }
  const canonical = edgeDataPath(path);
  const entry = canonical && entries.find((e) => e.p === canonical && e.t === client.country);
  if (!entry || !edgeDataComplete(canonical, client.country, entry.b)) return undefined;
  const clock = await ownClock(env, client);
  if (!clock || clock !== entry.c) return undefined;
  try {
    return JSON.parse(entry.b);
  } catch {
    return undefined;
  }
}
