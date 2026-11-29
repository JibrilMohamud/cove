/** Fixed diagnostic vocabulary only: never log SQL, tokens, headers or user data. */
export function bootstrapFailureKind(error: unknown): string {
  const messages: string[] = [];
  let cause = error;
  for (let i = 0; i < 4 && cause instanceof Error; i++) {
    messages.push(cause.message);
    cause = cause.cause;
  }
  const message = messages.join(" ");
  // The private isolated port forwards only these fixed infrastructure labels.
  const remote =
    /^isolated_authority:(d1-resource-window|d1-queue-full|d1-queue-wait|service-overloaded|transient-service|database|unclassified)$/.exec(
      message,
    );
  if (remote) return remote[1];
  const owner =
    /^owner_first_paint:(rate-limited|limiter-unavailable|d1-resource-window|d1-queue-full|d1-queue-wait|service-overloaded|transient-service|database|unclassified)$/.exec(
      message,
    );
  if (owner) return owner[1];
  if (/read limiter is unavailable/i.test(message)) return "limiter-unavailable";
  if (/presentation unavailable|missing candidate projection/i.test(message))
    return "presentation-absent";
  if (
    /invalid (?:presentation|display metadata|or expired private candidate projection)|unusable presentation snapshot/i.test(
      message,
    )
  )
    return "presentation-invalid";
  if (/private presentation binding required/i.test(message)) return "presentation-binding";
  if (/Please wait a minute/i.test(message)) return "rate-limited";
  // Distinguish documented D1 resource-window shedding from queue pressure.
  // Only fixed labels leave this function; never propagate provider text.
  if (/D1 DB is overloaded\. Too many resources consumed within a 10 second window/i.test(message))
    return "d1-resource-window";
  if (/D1 DB is overloaded\. Too many requests queued/i.test(message)) return "d1-queue-full";
  if (/D1 DB is overloaded\. Requests queued for too long/i.test(message)) return "d1-queue-wait";
  if (/Canonical read unavailable: HTTP 429 code 7429\b/i.test(message))
    return "service-overloaded";
  if (/overloaded|too many requests|queue.*full/i.test(message)) return "service-overloaded";
  if (/reset|restart|disconnected|transient|network|temporarily unavailable/i.test(message))
    return "transient-service";
  if (/D1_|database|sqlite/i.test(message)) return "database";
  if (/country mismatch|territorial mismatch/i.test(message)) return "territory-mismatch";
  if (/market projection/i.test(message)) return "market-projection";
  return "unclassified";
}
