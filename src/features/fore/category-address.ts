/**
 * Category addresses. A category's page lives at its full path in the
 * category tree (/ebooks/fiction/classics); a short address uses just its
 * name (/ebooks/classics) and leads to the category of that name.
 */
export type CategoryTreeNode = {
  slug?: string;
  path: string;
  depth?: number;
  featured?: boolean;
  sortOrder?: number;
  count: number;
  children?: CategoryTreeNode[];
};

export function flattenCategories(nodes: readonly CategoryTreeNode[]): CategoryTreeNode[] {
  return nodes.flatMap((node) => [node, ...flattenCategories(node.children || [])]);
}

/**
 * The full path for a short category name: the shallowest category with that
 * name, featured first, then by sort order and path (so "classics" is the
 * featured fiction Classics, not Children's Classics). Null when no category
 * has that name, or the name is not a single plain segment.
 */
export function categoryPathForName(
  nodes: readonly CategoryTreeNode[],
  name: string,
): string | null {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) return null;
  const match = flattenCategories(nodes)
    .filter((node) => node.slug === name)
    .sort(
      (a, b) =>
        (a.depth ?? 0) - (b.depth ?? 0) ||
        Number(!!b.featured) - Number(!!a.featured) ||
        (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
        (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    )[0];
  return match ? match.path : null;
}

/**
 * Paths of categories known to have no available books. Empty while counts
 * are still being calculated, so nothing is hidden on a guess.
 */
export function emptyCategoryPaths(
  nodes: readonly CategoryTreeNode[] | undefined,
  countsPending: boolean | undefined,
): Set<string> {
  if (!nodes?.length || countsPending) return new Set();
  return new Set(
    flattenCategories(nodes)
      .filter((node) => node.count <= 0)
      .map((node) => node.path),
  );
}
