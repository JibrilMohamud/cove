import { api } from "./client";

export function bookDetailQuery(
  id: string,
  userId: string | undefined,
  rightsCountry: string,
  locale: string,
  currency: string,
) {
  return {
    queryKey: ["product-detail", id, userId || "guest", rightsCountry, locale, currency],
    retry: false,
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api(`/books/${encodeURIComponent(id)}/detail`, "GET", undefined, { signal }),
  };
}
