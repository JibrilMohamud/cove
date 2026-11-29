import https from "node:https";
import { Readable } from "node:stream";
import { createGunzip, createInflate, createBrotliDecompress } from "node:zlib";
import { performance } from "node:perf_hooks";

/** Explicit HTTP/1.1 keep-alive transport. No warmup, preconnect, retry,
 * redirect or protocol change. TTFB callers start their clocks before get().
 * Only numeric/boolean/protocol diagnostics leave this module, never socket
 * addresses, URLs, headers, credentials or exceptions. */
export function timedHttpsClient(origin, { ca } = {}) {
  const target = new URL(origin);
  if (
    target.protocol !== "https:" ||
    target.username ||
    target.password ||
    target.search ||
    target.hash ||
    target.pathname !== "/"
  )
    throw Error("HTTPS origin required");
  const agent = new https.Agent({
    keepAlive: true,
    maxSockets: 64,
    maxFreeSockets: 64,
    maxTotalSockets: 64,
    ALPNProtocols: ["http/1.1"],
    ...(ca ? { ca } : {}),
  });
  let nextSocket = 0;
  const sockets = new WeakMap();
  const delta = (end, start) =>
    Number.isFinite(end) && Number.isFinite(start) ? Math.max(0, Math.round(end - start)) : null;
  return {
    close() {
      agent.destroy();
    },
    async get(path = "/", { headers = {}, signal = AbortSignal.timeout(15000) } = {}) {
      const url = new URL(path, target);
      if (url.origin !== target.origin) throw Error("Cross-origin probe denied");
      const start = performance.now();
      const timing = {
        socketReused: false,
        socketId: null,
        dnsMs: null,
        tcpMs: null,
        tlsMs: null,
        connectMs: null,
        clientQueueMs: null,
        sentToHeadersMs: null,
        headersMs: null,
        protocol: "http/1.1",
        tlsSessionReused: null,
      };
      let assigned, lookup, connected, sent;
      return new Promise((resolve, reject) => {
        const request = https.request(
          url,
          {
            agent,
            method: "GET",
            headers: { "accept-encoding": "gzip, deflate, br", ...headers },
            signal,
          },
          (response) => {
            const arrived = performance.now();
            timing.headersMs = delta(arrived, start);
            timing.sentToHeadersMs = delta(arrived, sent);
            const responseHeaders = new Headers();
            for (const [name, value] of Object.entries(response.headers)) {
              if (value === undefined) continue;
              for (const item of Array.isArray(value) ? value : [value])
                responseHeaders.append(name, item);
            }
            let body = response;
            const encoding = response.headers["content-encoding"];
            const decoder =
              encoding === "gzip"
                ? createGunzip()
                : encoding === "deflate"
                  ? createInflate()
                  : encoding === "br"
                    ? createBrotliDecompress()
                    : null;
            if (decoder) {
              response.on("error", (error) => decoder.destroy(error));
              body = response.pipe(decoder);
              responseHeaders.delete("content-encoding");
              responseHeaders.delete("content-length");
            }
            resolve({
              response: new Response(Readable.toWeb(body), {
                status: response.statusCode,
                headers: responseHeaders,
              }),
              transport: timing,
            });
          },
        );
        request.on("socket", (socket) => {
          assigned = performance.now();
          timing.clientQueueMs = delta(assigned, start);
          let metadata = sockets.get(socket);
          timing.socketReused = !!request.reusedSocket;
          if (!metadata) {
            metadata = { id: ++nextSocket };
            sockets.set(socket, metadata);
          }
          timing.socketId = metadata.id;
          if (request.reusedSocket) {
            timing.tlsSessionReused = socket.isSessionReused?.() ?? null;
            return;
          }
          socket.once("lookup", () => {
            lookup = performance.now();
            timing.dnsMs = delta(lookup, assigned);
          });
          socket.once("connect", () => {
            connected = performance.now();
            timing.tcpMs = delta(connected, lookup ?? assigned);
          });
          socket.once("secureConnect", () => {
            const secure = performance.now();
            timing.tlsMs = delta(secure, connected);
            timing.connectMs = delta(secure, assigned);
            timing.tlsSessionReused = socket.isSessionReused?.() ?? null;
          });
        });
        request.once("finish", () => {
          sent = performance.now();
        });
        request.once("error", reject);
        request.end();
      });
    },
  };
}

export function ownerPhaseTiming(headers) {
  const names = {
    ownerHandlerMs: "owner_handler",
    ownerD1Ms: "owner_d1",
    ownerSqlMs: "owner_sql",
    ownerCalls: "owner_calls",
    ownerStatements: "owner_statements",
    serviceHeadersMs: "service_headers",
  };
  const parts = (headers.get("server-timing") || "").split(",");
  const result = {};
  for (const [key, name] of Object.entries(names)) {
    const pattern = new RegExp(`^cove_(?:backend_)?${name};dur=([0-9]+(?:\\.[0-9]+)?)$`);
    const match = parts.map((x) => pattern.exec(x.trim())).find(Boolean);
    result[key] = match && Number(match[1]) <= 12000 ? Number(match[1]) : null;
  }
  const trace = headers.get("x-cove-performance-trace") || "";
  result.trace = /^[a-f0-9]{32}$/.test(trace) ? trace : null;
  return result;
}
