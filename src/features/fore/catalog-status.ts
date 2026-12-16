export function catalogStatus(
  catalog:
    | { results?: unknown[]; count?: number | null; countPending?: boolean; preview?: boolean }
    | undefined,
  failed: boolean,
  inFilters = false,
) {
  if (!catalog) return failed ? "Catalog unavailable" : "Finding books…";
  if (catalog.countPending || catalog.preview || catalog.count == null)
    return inFilters && catalog.results?.length
      ? "Books available to read"
      : "Explore the collection";
  return catalog.count === 1 ? "1 book" : `${catalog.count.toLocaleString()} books`;
}
