import assert from "node:assert/strict";
const qaOrigin = "https://cove-commerce-customer-qa-stage.cove-qa-reads.workers.dev";
const marker = "x-cove-qa-ingress-instance";
function receipt(response, instance) {
  const status = response.status();
  const headers = response.headers();
  const seen = headers[marker];
  // Only an edge 404 before application entry can delay pre-login readiness.
  // A response from the current or an old marked application fails at once.
  if (
    status === 404 &&
    !seen &&
    !headers["x-fore-request-id"] &&
    !headers["x-robots-tag"] &&
    !headers["content-security-policy"]
  )
    return { ready: false, status };
  assert.equal(seen, instance, "QA browser reached an unverified application deployment");
  assert.equal(status, 200, "QA application readiness returned a real failure");
  assert.match(headers["cache-control"] || "", /no-store/);
  return { ready: true, status };
}

// Browser preparation only: GET the homepage and fixed auth-options endpoint.
// No login, checkout, webhook, media grant or refund can be replayed here.
export async function prepareCommerceBrowser({
  page,
  origin,
  headers,
  instance,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  assert.match(instance || "", /^[a-f0-9]{32}$/);
  assert.equal(new URL(origin).origin, qaOrigin);
  const observations = { waves: 0, edge404: 0 };
  let cleanWaves = 0;
  for (let attempt = 1; attempt <= 30; attempt++) {
    observations.waves++;
    const navigation = await page.goto(qaOrigin + "/", {
      waitUntil: "domcontentloaded",
      timeout: 15000,
    });
    assert.ok(navigation, "QA browser navigation returned no HTTP response");
    assert.equal(navigation.url(), qaOrigin + "/", "QA browser navigation redirected");
    let ready = receipt(navigation, instance).ready;
    if (ready) {
      assert.match(navigation.headers()["content-type"] || "", /text\/html/);
      const api = await page.context().request.get(qaOrigin + "/api/fore/auth/options", {
        headers,
        maxRedirects: 0,
        timeout: 15000,
      });
      assert.equal(api.url(), qaOrigin + "/api/fore/auth/options");
      ready = receipt(api, instance).ready;
      if (ready) {
        const body = await api.json();
        assert.equal(body?.available, true, "QA auth router is unavailable");
        cleanWaves++;
        if (cleanWaves === 3) return observations;
        if (attempt < 30) await sleep(2000);
        continue;
      }
    }
    cleanWaves = 0;
    observations.edge404++;
    if (attempt < 30) await sleep(2000);
  }
  throw Error("QA browser ingress did not settle before login: edge404=" + observations.edge404);
}

// Control-plane preparation for the exact disposable commerce application.
// A successful upload alone does not mean every workers.dev edge has it.
export async function waitForCommerceDeployment({
  token,
  deployedAfter,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
}) {
  assert.ok(typeof token === "string" && token.length >= 20);
  assert.ok(Number.isFinite(deployedAfter) && deployedAfter > 0);
  const deadline = now() + 180000;
  while (now() < deadline) {
    const response = await fetchImpl(
      "https://api.cloudflare.com/client/v4/accounts/f51e8ccbc394e2d6016ff8c2c303d54b/workers/scripts/cove-commerce-customer-qa-stage/deployments",
      {
        method: "GET",
        headers: { authorization: "Bearer " + token },
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      },
    );
    const body = await response.json();
    assert.ok(response.ok && body?.success === true, "QA deployment control-plane read failed");
    const latest = body.result?.deployments?.[0];
    const created = Date.parse(String(latest?.created_on || ""));
    if (
      Number.isFinite(created) &&
      created >= deployedAfter - 3000 &&
      latest.versions?.length === 1 &&
      latest.versions[0].percentage === 100 &&
      /^[a-f0-9-]{36}$/.test(latest.versions[0].version_id || "") &&
      now() - created >= 75000
    )
      return;
    await sleep(2000);
  }
  throw Error("Fresh 100% QA deployment did not settle before browser preparation");
}

// Never use context-wide extraHTTPHeaders for QA credentials. Chromium CDP
// scopes the injected headers to each individual request, including redirects.
export function commerceIngressHeadersForRequest(url, headers, origin, ingress) {
  const sameOrigin = new URL(url).origin === new URL(origin).origin;
  const names = new Set(Object.keys(ingress).map((name) => name.toLowerCase()));
  const result = Object.entries(headers)
    .filter(
      ([name, value]) =>
        !names.has(name.toLowerCase()) ||
        (!sameOrigin && !Object.values(ingress).includes(String(value))),
    )
    .map(([name, value]) => ({ name, value: String(value) }));
  if (sameOrigin) for (const [name, value] of Object.entries(ingress)) result.push({ name, value });
  return result;
}

export async function installCommerceBrowserIngress(page, origin, ingress) {
  const cdp = await page.context().newCDPSession(page);
  cdp.on("Fetch.requestPaused", (event) => {
    void (async () => {
      try {
        const headers = commerceIngressHeadersForRequest(
          event.request.url,
          event.request.headers,
          origin,
          ingress,
        );
        await cdp.send("Fetch.continueRequest", { requestId: event.requestId, headers });
      } catch {
        // Never allow a failed interception to send an unscoped credential.
        await cdp
          .send("Fetch.failRequest", {
            requestId: event.requestId,
            errorReason: "BlockedByClient",
          })
          .catch(() => {});
      }
    })();
  });
  await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
}

export function commerceLoginFailure(status) {
  if (status === 401)
    return "Deployed Cove rejected QA identity; verify the two confirmed accounts and credentials";
  if (status === 429)
    return "Deployed Cove authentication is rate limited; do not replay credentials";
  if (status >= 500)
    return "Deployed Cove or its authentication provider is unavailable; inspect redacted provider and ingress logs";
  return "Deployed Cove auth routing failed; check API readiness and request status";
}

export async function assertCommerceAuthProviderReady({ page, origin, headers, instance }) {
  assert.equal(new URL(origin).origin, qaOrigin);
  assert.match(instance, /^[a-f0-9]{32}$/);
  const url = qaOrigin + "/api/fore/auth/provider-readiness";
  const response = await page.context().request.get(url, {
    headers,
    maxRedirects: 0,
    timeout: 15000,
  });
  assert.equal(response.url(), url, "QA provider readiness redirected");
  assert.equal(
    response.headers()[marker],
    instance,
    "QA provider probe reached a different deployment",
  );
  assert.match(response.headers()["cache-control"] || "", /no-store/);
  const result = await response.json().catch(() => null);
  if (response.status() !== 200) {
    const reasons = [
      "configuration_missing",
      "transport_failure",
      "provider_http_failure",
      "provider_contract_invalid",
    ];
    const reason = reasons.includes(result?.reason) ? result.reason : "application_route_failure";
    const status = result?.providerStatus;
    const providerStatus =
      Number.isInteger(status) && (status === 0 || (status >= 100 && status <= 599)) ? status : 0;
    throw new Error(
      commerceLoginFailure(response.status()) +
        " (" +
        reason +
        ", upstream=" +
        providerStatus +
        ")",
    );
  }
  assert.equal(result?.available, true, "Authentication provider readiness unavailable");
}
