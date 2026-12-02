// Credential handoff diagnostics intentionally contain only fixed labels and HTTP
// status codes. Never log response bodies, request headers, tokens or URLs.
export async function pollCandidateAuthorization({
  requestUrl, requestToken, broker, fetchImpl = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = console.log, attempts = 60,
}) {
  if (!requestUrl || !requestToken) throw Error("GitHub OIDC is not configured (id-token: write required)");
  let last = "not_started";
  for (let attempt = 0; attempt < attempts; attempt++) {
    let response;
    try {
      response = await fetchImpl(requestUrl, {
        headers: { Authorization: "Bearer " + requestToken },
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      last = "github_oidc_transport_error";
    }
    if (response) {
      if (!response.ok) {
        last = "github_oidc_http_" + response.status;
        if ([400, 401, 403, 404].includes(response.status)) throw Error(last);
      } else {
        let value;
        try {
          ({ value } = await response.json());
        } catch {
          throw Error("github_oidc_invalid_response");
        }
        if (typeof value !== "string" || !value) throw Error("github_oidc_missing_identity");
        let handoff;
        try {
          handoff = await fetchImpl(broker, {
            method: "POST",
            headers: { Authorization: "Bearer " + value },
            signal: AbortSignal.timeout(15000),
          });
        } catch {
          last = "broker_transport_error";
        }
        if (handoff) {
          if (handoff.ok) {
            let data;
            try {
              data = await handoff.json();
            } catch {
              throw Error("broker_invalid_response");
            }
            if (typeof data?.token !== "string" || data.token.length < 20)
              throw Error("broker_invalid_authorization");
            return data.token;
          }
          last = "broker_http_" + handoff.status;
          if (![401, 403, 404, 408, 429].includes(handoff.status) && handoff.status < 500)
            throw Error(last);
        }
      }
    }
    if (attempt % 5 === 0 || attempt === attempts - 1)
      log("Awaiting exact-checkout candidate authorization: " + last);
    if (attempt + 1 < attempts) await sleep(15000);
  }
  throw Error("No verified short-lived candidate authorization received; last failure: " + last);
}
