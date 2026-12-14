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
export const READER_STATE_DB_ID: string;
export function partitionReaderState(
  primary: CatalogDB,
  state: CatalogDB,
  activity?: boolean,
): CatalogDB;
export function eraseReaderState(
  env: {
    READER_STATE_DB?: CatalogDB;
    COVE_READER_STATE_DB_ID?: string;
    COVE_READER_ACTIVITY_ENABLED?: string;
  },
  userId: string,
): Promise<void>;
