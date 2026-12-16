-- Current anonymous localization generation. Install on the canonical primary
-- before enrolling revision-bound reuse. All mutations advance the same epoch
-- in their existing transaction; no new runtime writer or positive grant.
CREATE TABLE IF NOT EXISTS cove_homepage_localization_revision (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  epoch TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision>=0 AND revision<9007199254740991)
);
INSERT OR IGNORE INTO cove_homepage_localization_revision VALUES(1,lower(hex(randomblob(16))),0);
CREATE TRIGGER IF NOT EXISTS cove_home_locale_storefront_markets_insert
AFTER INSERT ON storefront_markets
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_storefront_markets_update
AFTER UPDATE ON storefront_markets
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_storefront_markets_delete
AFTER DELETE ON storefront_markets
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_storefront_locales_insert
AFTER INSERT ON storefront_locales
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_storefront_locales_update
AFTER UPDATE ON storefront_locales
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_storefront_locales_delete
AFTER DELETE ON storefront_locales
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_storefront_market_locales_insert
AFTER INSERT ON storefront_market_locales
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_storefront_market_locales_update
AFTER UPDATE ON storefront_market_locales
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_storefront_market_locales_delete
AFTER DELETE ON storefront_market_locales
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_storefront_payment_methods_insert
AFTER INSERT ON storefront_payment_methods
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_storefront_payment_methods_update
AFTER UPDATE ON storefront_payment_methods
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_storefront_payment_methods_delete
AFTER DELETE ON storefront_payment_methods
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_ui_translation_bundles_insert
AFTER INSERT ON ui_translation_bundles
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_ui_translation_bundles_update
AFTER UPDATE ON ui_translation_bundles
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_ui_translation_bundles_delete
AFTER DELETE ON ui_translation_bundles
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_ui_translation_messages_insert
AFTER INSERT ON ui_translation_messages
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_ui_translation_messages_update
AFTER UPDATE ON ui_translation_messages
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS cove_home_locale_ui_translation_messages_delete
AFTER DELETE ON ui_translation_messages
BEGIN
  UPDATE cove_homepage_localization_revision SET revision=revision+1 WHERE singleton=1;
END;
UPDATE cove_homepage_localization_revision SET epoch=lower(hex(randomblob(16))),revision=0 WHERE singleton=1;
