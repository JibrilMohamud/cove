import type { CatalogDB } from "../../src/features/fore/catalog-model.server";
export const REFRESH_DB_ID: string;
export const SUMMARY_SELECT: string;
export const MAX_DELTA_REVISIONS: number;
export const MAX_DELTA_DOCUMENTS: number;
export function refreshCatalogQueryTick(
  source: CatalogDB,
  target: CatalogDB,
  options?: { maxPages?: number; maxWallMs?: number; clock?: () => number },
): Promise<{ state: string; pages: number; revision?: number; documents?: number; revisions?: number }>;
