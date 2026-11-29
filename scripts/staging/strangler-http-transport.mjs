import assert from "node:assert/strict";
import { connect } from "node:http2";
import { performance } from "node:perf_hooks";
import { brotliDecompress, gunzip, inflate } from "node:zlib";
import { promisify } from "node:util";
const decodeBrotli = promisify(brotliDecompress);
const decodeGzip = promisify(gunzip);
const decodeDeflate = promisify(inflate);

// A separate diagnostic arm. Default requests retain native fetch/HTTP1.
// Both arms enforce identical status, body, rights and hard latency checks.
export const stageTransport = process.env.COVE_STAGE_HTTP2 === "1" ? "http2" : "native-fetch";
let origin = "https://cove-strangler-m1-staging.cove-jibrilmohamud.workers.dev";
// Bounded, isolated load-client pool: one congested HTTP/2 connection must
// not skew the D1-free control and storefront latency measurements together.
// Sixteen independent TLS connections bound each stream's queueing depth
// during a 100-RPS trial. No request is replayed after a stream is created.
const sessionPool = Array.from({ length: 16 }, () => ({
  client: undefined,
  connecting: undefined,
}));
let nextSession = 0;
const spans = new WeakMap();
let newConnections = 0;
let receivedGoaway = 0;
let abortedBeforeHeaders = 0;

export function stageTransportCounters() {
  return { newConnections, receivedGoaway, abortedBeforeHeaders };
}

// Only pre-approved Cove stage origins can receive the benchmark bearer.
export function setStageTransportOrigin(url) {
  const target = new URL(url);
  assert.equal(target.protocol, "https:");
  assert.ok(
    /^(?:cove-arch-[0-9]+-[0-9]+|cove-strangler-m1-staging)\.cove-jibrilmohamud\.workers\.dev$/.test(
      target.hostname,
    ) || target.hostname === "cove-strangler-m1-staging.cove-qa-reads.workers.dev",
    "Unapproved protected stage origin",
  );
  assert.equal(target.port, "");
  if (target.origin === origin) return;
  closeStageTransport();
  origin = target.origin;
}

function retireSession(slot, client) {
  if (slot.client === client) {
    slot.client = undefined;
    slot.connecting = undefined;
  }
}

async function getSession(slot) {
  // HTTP/2 GOAWAY forbids creating new streams, even while earlier streams
  // finish successfully. Never reuse an ended/rejecting connect promise.
  if (slot.client?.closed || slot.client?.destroyed) retireSession(slot, slot.client);
  if (!slot.connecting) {
    const client = connect(origin);
    newConnections++;
    slot.client = client;
    client.setTimeout(15000, () => client.destroy(new Error("Protected stage session timed out")));
    // Individual streams record their own errors; protect the event emitter.
    client.on("error", () => {});
    client.on("goaway", () => {
      receivedGoaway++;
      retireSession(slot, client);
      client.close();
    });
    client.on("close", () => retireSession(slot, client));
    const pending = new Promise((resolve, reject) => {
      let established = false;
      client.once("connect", () => {
        established = true;
        if (client.alpnProtocol !== "h2") {
          retireSession(slot, client);
          client.destroy();
          reject(new Error("Protected stage did not negotiate HTTP2"));
        } else resolve(client);
      });
      client.once("error", (error) => {
        retireSession(slot, client);
        reject(error);
      });
      client.once("close", () => {
        if (!established) reject(new Error("Protected stage closed before connection"));
      });
    });
    slot.connecting = pending;
  }
  return slot.connecting;
}

/**
 * Establish the ordinary 16-session load-client TLS/h2 transport BEFORE
 * a sustained benchmark starts. Cold Worker acceptance is a separate,
 * untouched 3-deployment check; this does not send a Worker request, create
 * any D1 read, replay a response, or discard a measured load sample.
 * A broken client/provider TLS session fails before the acceptance campaign.
 */
export async function primeStageTransportConnections() {
  if (stageTransport !== "http2") return { mode: stageTransport, primed: 0 };
  const sessions = await Promise.all(sessionPool.map((slot) => getSession(slot)));
  assert.equal(sessions.length, sessionPool.length);
  if (
    sessions.some((session) => session.closed || session.destroyed || session.alpnProtocol !== "h2")
  )
    throw new Error("Protected HTTP2 transport was not ready before load");
  return { mode: "http2", primed: sessions.length };
}

export async function stageFetch(url, options = {}) {
  assert.equal(new URL(url).origin, origin, "Never send stage credentials to another origin");
  if (stageTransport !== "http2") return fetch(url, options);
  const started = performance.now();
  const parsed = new URL(url);
  const outgoing = {
    ":method": options.method || "GET",
    ":path": parsed.pathname + parsed.search,
    ...Object.fromEntries(new Headers(options.headers)),
  };
  // Fair dispatch across sixteen TLS/h2 sessions reduces connection-level
  // flow-control head-of-line blocking. Each request is still measured, not retried.
  const slot = sessionPool[nextSession++ % sessionPool.length];
  let client = await getSession(slot);
  let stream;
  try {
    stream = client.request(outgoing);
  } catch (error) {
    // Retry only an attempt that could not create an HTTP/2 stream. Do not
    // replay sent requests, unexpected failures, or response-bearing errors.
    if (!client.closed && !client.destroyed) throw error;
    retireSession(slot, client);
    client = await getSession(slot);
    stream = client.request(outgoing);
  }
  return new Promise((resolve, reject) => {
    const span = { created: started };
    if (!stream.pending) span.sent = performance.now();
    stream.once("ready", () => {
      span.sent = performance.now();
    });
    let responded = false;
    let finished = false;
    let bodyResolve;
    let bodyReject;
    const body = new Promise((resolveBody, rejectBody) => {
      bodyResolve = resolveBody;
      bodyReject = rejectBody;
    });
    // A reset before response headers must not cause an unhandled rejection.
    body.catch(() => {});
    const chunks = [];
    let bytes = 0;
    let encoding = "identity";
    const abort = () => {
      const error = new Error("Protected stage request timed out");
      error.code = "STAGE_HTTP2_DEADLINE";
      stream.destroy(error);
    };
    const cleanup = () => options.signal?.removeEventListener("abort", abort);
    if (options.signal?.aborted) {
      stream.destroy();
      reject(new Error("Protected stage request already aborted"));
      return;
    }
    options.signal?.addEventListener("abort", abort, { once: true });
    stream.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > 4 * 1024 * 1024) {
        stream.destroy(new Error("Protected stage response exceeds bounded fixture size"));
        return;
      }
      chunks.push(chunk);
    });
    stream.once("response", (incoming) => {
      responded = true;
      span.received = performance.now();
      encoding = String(incoming["content-encoding"] || "identity").toLowerCase();
      const headers = new Headers();
      for (const [key, value] of Object.entries(incoming))
        if (!key.startsWith(":") && value !== undefined)
          headers.set(key, Array.isArray(value) ? value.join(", ") : String(value));
      const response = {
        status: Number(incoming[":status"]),
        headers,
        text: () => body,
      };
      spans.set(response, span);
      resolve(response);
    });
    stream.once("end", async () => {
      finished = true;
      cleanup();
      try {
        const encoded = Buffer.concat(chunks);
        const options = { maxOutputLength: 4 * 1024 * 1024 };
        // Decode asynchronously on libuv's worker pool: 2,000 concurrent
        // valid HTML bodies must still be read and checked, but one large
        // Brotli response must not block the same event loop that timestamps
        // *other* in-flight HTTP/2 response headers. No retry, truncation,
        // body omission or change to the 4 MiB cap is permitted here.
        const decoded =
          encoding === "br"
            ? await decodeBrotli(encoded, options)
            : encoding === "gzip"
              ? await decodeGzip(encoded, options)
              : encoding === "deflate"
                ? await decodeDeflate(encoded, options)
                : encoding === "identity"
                  ? encoded
                  : null;
        if (!decoded) throw new Error("Unsupported stage response content encoding");
        span.wireBytes = bytes;
        span.decodedBytes = decoded.length;
        bodyResolve(decoded.toString("utf8"));
      } catch (error) {
        bodyReject(error);
      }
    });
    stream.once("error", (error) => {
      cleanup();
      if (!responded) abortedBeforeHeaders++;
      bodyReject(error);
      if (!responded) reject(error);
    });
    stream.once("close", () => {
      cleanup();
      if (!finished) {
        const error = new Error("Protected stage stream closed before complete response");
        error.code = "STAGE_HTTP2_PREMATURE_CLOSE";
        bodyReject(error);
        if (!responded) reject(error);
      }
    });
    stream.end();
  });
}

export function stageTransportSpan(response) {
  return spans.get(response);
}

export function closeStageTransport() {
  for (const slot of sessionPool) {
    const live = slot.client;
    retireSession(slot, live);
    live?.close();
  }
}
