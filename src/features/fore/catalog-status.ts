export function catalogStatus(
  catalog: { count?: number | null; countPending?: boolean; preview?: boolean } | undefined,
  failed: boolean,
) {
  if (!catalog) return failed ? "Catalog unavailable" : "Finding books…";
  if (catalog.countPending || catalog.preview || catalog.count == null)
    return "Explore the collection";
  return catalog.count === 1 ? "1 book" : `${catalog.count.toLocaleString()} books`;
}
