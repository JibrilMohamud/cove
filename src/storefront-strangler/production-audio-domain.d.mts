import type { CatalogDB } from "../features/fore/catalog-model.server";
export const LEGACY_AUDIO_DB_ID: string;
export const LEGACY_AUDIO_SOURCE_ID: string;
export function partitionLegacyAudioDb(primary: CatalogDB, audio: CatalogDB): CatalogDB;
export function activeLegacyAudioDb(db: CatalogDB): CatalogDB;
export function legacyAudioOwnerDb(env: {
  PRIMARY_DB?: CatalogDB;
  LEGACY_AUDIO_DB?: CatalogDB;
  COVE_LEGACY_AUDIO_ENABLED?: string;
  COVE_LEGACY_AUDIO_DB_ID?: string;
}): CatalogDB;

export function eraseIsolatedLegacyAudioPlayback(
  env: Parameters<typeof legacyAudioOwnerDb>[0],
  userId: string,
): Promise<void>;
