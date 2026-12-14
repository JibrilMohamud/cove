import type { CatalogDB } from "../features/fore/catalog-model.server";
export function readerProjection(primary: CatalogDB, target: CatalogDB): CatalogDB;
export function drainReaderProjection(source: CatalogDB, target: CatalogDB): Promise<number>;
