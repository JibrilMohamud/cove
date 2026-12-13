// Shared nonmutating provider contract for isolated browser QA and runner diagnostics.
// Never include provider bodies, credentials, exception text or account information.
export async function probeAuthProviderSettings(
  url: string,
  publishableKey: string,
  transport: typeof fetch = fetch,
) {
  let response: Response;
  try {
    response = await transport(url.replace(/\/$/, "") + "/auth/v1/settings", {
      headers: { apikey: publishableKey },
      signal: AbortSignal.timeout(8000),
      redirect: "manual",
    });
  } catch {
    return { available: false, reason: "transport_failure", providerStatus: 0 };
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return { available: false, reason: "provider_http_failure", providerStatus: response.status };
  }
  try {
    const data = await response.json();
    if (typeof data?.mailer_autoconfirm !== "boolean")
      return {
        available: false,
        reason: "provider_contract_invalid",
        providerStatus: response.status,
      };
    return { available: true, reason: "ready", providerStatus: response.status };
  } catch {
    return {
      available: false,
      reason: "provider_contract_invalid",
      providerStatus: response.status,
    };
  }
}
