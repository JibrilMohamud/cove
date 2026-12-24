/* eslint-disable prettier/prettier -- Historic retirement receipts are immutable; only independently reviewed current source can supersede the byte-pin. */
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {reverseProductionQuarantineDelta,reverseProductionQuarantineCommerceDelta} from "./production-quarantine-source-delta.mjs";
import {reverseSearchAvailabilityRowsDelta,reverseApiCatalogTitleDelta} from "./catalog-title-availability-source-delta.mjs";

// Exact source bytes from the independent 2026-11-22 integration scanner.
// These are a *new* review boundary, not edits to historical attestations and
// NEVER evidence of current external legal authority or production exclusivity.
const integrated=Object.freeze({
 "src/features/fore/account-management.server.ts":"53e136af17170a9e05bf111a20b3ebebd6d950a2c0ad5a9a9ed0ed4a7664bfb5",
 "src/features/fore/api.server.ts":"9082ea9d354c964ee4955c11fb26472b637092806d30f7b2ec9cbaba15749a85",
 "src/features/fore/catalog-model.server.ts":"c4d03da0a2428d5290c000d5d39f6129f2491254335c975e3acb0a340c0f172b",
 "src/features/fore/commerce.server.ts":"68843d3739fcb765c9f40873601b0e685fcc590db73bd55cd0b606a716d7b830",
 "src/features/fore/delivery.server.ts":"0f95dd892fe1ca1277d7dd412139586debaad5acd70ad5f9496f420d5a8a1347",
 "src/features/fore/localization.server.ts":"02852814c24e749359ed751717a8387ab6dc75ba4ecba78d6058ecbbfba919e1",
 "src/features/fore/promotions.server.ts":"05c37488918235a18839605db9873bc9f645b465e238ffcf9680bbd4b0618047",
 "src/features/fore/publishing.server.ts":"0518338b3a9512c82075dc89fcba927f80d04b54ec7e57ba8a3b3726d069b2a8",
 "src/features/fore/publishing-trust.server.ts":"7b712809bd58a2d0456ad38da3b0ecb75621688dedd070a2f8687ebef6765590",
 "src/features/fore/regional-epub-asset-repair.server.ts":"27322f92d09b409c0913cdc96e523f0b610999a685a325fd3a0642fdb98c0443",
 "src/features/fore/rights.server.ts":"a7839d53ae20ffa3351bd6fbef797bd3d06dfb30c7d390168c195be8680e5fa2",
 "src/features/fore/search.server.ts":"6058f067527184f817f2759c0385129a344c67ea995d4fe46a58e53ea561f356",
 "src/features/fore/traditional-publishing.server.ts":"364406b8ed38f06563a6e307aa0512e64b41c926ee7236bf34e216e8f0166191",
 "src/storefront-strangler/legal-authority.worker.ts":"d8872ecce04958036b03036995c934dfe9d4de615a612a6714fc11b3573f8c9e"
});
// Restore only the reviewed display-only cold HTML delta. Every other byte
// (SQL, market and locale negotiation, staff checks, mutation routing) must
// still match the immutable original source pin.
export function reverseColdHtmlLocalizationDelta(source) {
 // PR1072: independently compare the seven anonymous read-only localization hunks
 // with b3b2f372; reverse precisely those hunks before the older cold-HTML delta.
 // Preference/staff mutation and legal routing bytes remain covered by the original pin.
 const contentionDelta=[
  [
    " * Keep empty locales distinct from a missing market so fallback behavior stays\n * identical to the former independent market/locale reads.\n */\nexport type AnonymousContextRead = (sql: string, args: unknown[]) => Promise<{ results: any[] }>;\n\nasync function marketWithSupportedLocales(\n  db: StorefrontDB,\n  country: string,\n  includeMarkets = false,\n  anonymousLocales?: string[],\n  includeHomePageRows = false,\n  anonymousRead?: AnonymousContextRead,\n) {\n  // Add an independent presentation-only market list to the same D1 response\n  // for anonymous homepage bootstrap. All markets are fresh for THIS request.\n",
    " * Keep empty locales distinct from a missing market so fallback behavior stays\n * identical to the former independent market/locale reads.\n */\nasync function marketWithSupportedLocales(\n  db: StorefrontDB,\n  country: string,\n  includeMarkets = false,\n  anonymousLocales?: string[],\n) {\n  // Add an independent presentation-only market list to the same D1 response\n  // for anonymous homepage bootstrap. All markets are fresh for THIS request.\n"
  ],
  [
    "              WHERE ml2.country_code=sm.country_code AND ml2.active=1) locales\n          FROM storefront_markets sm\n          WHERE sm.market_status='active' ORDER BY sm.display_name\n        )) available_markets_json\n        ${includeHomePageRows ? `,\n        (SELECT json_group_array(json_object(\n          'path', p.path,\n          'page_type', p.page_type,\n",
    "              WHERE ml2.country_code=sm.country_code AND ml2.active=1) locales\n          FROM storefront_markets sm\n          WHERE sm.market_status='active' ORDER BY sm.display_name\n        )) available_markets_json,\n        (SELECT json_group_array(json_object(\n          'path', p.path,\n          'page_type', p.page_type,\n"
  ],
  [
    "            AND (starts_at IS NULL OR starts_at<=datetime('now'))\n            AND (ends_at IS NULL OR ends_at>datetime('now'))\n          ORDER BY rowid LIMIT 65\n        ) p) homepage_presentation_json` : \"\"}`\n    : \"\";\n  // Cookie-free homepage requests have no currency override or account\n  // preference. Negotiate their locale and read its translations/payment\n",
    "            AND (starts_at IS NULL OR starts_at<=datetime('now'))\n            AND (ends_at IS NULL OR ends_at>datetime('now'))\n          ORDER BY rowid LIMIT 65\n        ) p) homepage_presentation_json`\n    : \"\";\n  // Cookie-free homepage requests have no currency override or account\n  // preference. Negotiate their locale and read its translations/payment\n"
  ],
  [
    "        WHERE locale=o.locale AND status='active' ORDER BY version DESC LIMIT 1)\n      JOIN ui_translation_messages t ON t.bundle_id=b.id ORDER BY o.precedence DESC\n    )) translation_messages_json` : \"\";\n  const statement = `${anonymousPrelude}\n          SELECT m.*,l.locale active_locale,l.language_code active_language_code,\n          l.direction active_direction,${anonymousLocales ? \"l\" : \"ml\"}.priority active_priority\n          ${marketProjection}${anonymousProjection}\n",
    "        WHERE locale=o.locale AND status='active' ORDER BY version DESC LIMIT 1)\n      JOIN ui_translation_messages t ON t.bundle_id=b.id ORDER BY o.precedence DESC\n    )) translation_messages_json` : \"\";\n  const rows = (\n    await db\n      .prepare(\n        `${anonymousPrelude}\n          SELECT m.*,l.locale active_locale,l.language_code active_language_code,\n          l.direction active_direction,${anonymousLocales ? \"l\" : \"ml\"}.priority active_priority\n          ${marketProjection}${anonymousProjection}\n"
  ],
  [
    "          LEFT JOIN storefront_locales l\n            ON l.locale=ml.locale AND l.status='active'\n          WHERE m.country_code=? AND m.market_status='active'\n          ORDER BY ml.priority,l.locale`}`;\n  const args = anonymousLocales ? [country, JSON.stringify(anonymousLocales)] : [country];\n  const rows = (await (anonymousLocales && anonymousRead\n    ? anonymousRead(statement, args)\n    : db.prepare(statement).bind(...args).all<any>())).results;\n  const availableMarkets: Awaited<ReturnType<typeof storefrontMarkets>> | undefined =\n    includeMarkets && rows[0]\n      ? (JSON.parse(String(rows[0].available_markets_json || \"[]\")) as any[]).map((row) => ({\n",
    "          LEFT JOIN storefront_locales l\n            ON l.locale=ml.locale AND l.status='active'\n          WHERE m.country_code=? AND m.market_status='active'\n          ORDER BY ml.priority,l.locale`}`,\n      )\n      .bind(...(anonymousLocales ? [country, JSON.stringify(anonymousLocales)] : [country]))\n      .all<any>()\n  ).results;\n  const availableMarkets: Awaited<ReturnType<typeof storefrontMarkets>> | undefined =\n    includeMarkets && rows[0]\n      ? (JSON.parse(String(rows[0].available_markets_json || \"[]\")) as any[]).map((row) => ({\n"
  ],
  [
    "      : undefined;\n  // A 65th row signals overflow; the consumer must use its live D1 page\n  // lookup rather than omit a territory/language entry.\n  const homepageRows = includeHomePageRows && rows[0]\n    ? (JSON.parse(String(rows[0].homepage_presentation_json || \"[]\")) as Record<string, unknown>[])\n    : null;\n  return {\n",
    "      : undefined;\n  // A 65th row signals overflow; the consumer must use its live D1 page\n  // lookup rather than omit a territory/language entry.\n  const homepageRows = includeMarkets && rows[0]\n    ? (JSON.parse(String(rows[0].homepage_presentation_json || \"[]\")) as Record<string, unknown>[])\n    : null;\n  return {\n"
  ],
  [
    "  onHomePageRows?: (rows: Record<string, unknown>[] | null) => void,\n  onFailureStage?: (stage: \"preference\" | \"market\" | \"locale\" | \"currency\" | \"details\") => void,\n  includeUiMessages = true,\n  anonymousRead?: AnonymousContextRead,\n): Promise<StorefrontContext> {\n  // Only fixed identifiers leave the resolver; preserve original exceptions,\n  // SQL, authorization, locale selection, and payment/rights semantics.\n",
    "  onHomePageRows?: (rows: Record<string, unknown>[] | null) => void,\n  onFailureStage?: (stage: \"preference\" | \"market\" | \"locale\" | \"currency\" | \"details\") => void,\n  includeUiMessages = true,\n): Promise<StorefrontContext> {\n  // Only fixed identifiers leave the resolver; preserve original exceptions,\n  // SQL, authorization, locale selection, and payment/rights semantics.\n"
  ],
  [
    "    effectiveCountry,\n    includeMarkets,\n    anonymousLocales,\n    !!onHomePageRows,\n    anonymousRead,\n  ));\n  if (!selectedMarket) {\n    effectiveCountry = network.country;\n",
    "    effectiveCountry,\n    includeMarkets,\n    anonymousLocales,\n  ));\n  if (!selectedMarket) {\n    effectiveCountry = network.country;\n"
  ],
  [
    "      effectiveCountry,\n      includeMarkets,\n      anonymousLocales,\n      !!onHomePageRows,\n      anonymousRead,\n    )));\n  }\n  if (!selectedMarket) {\n",
    "      effectiveCountry,\n      includeMarkets,\n      anonymousLocales,\n    )));\n  }\n  if (!selectedMarket) {\n"
  ],
  [
    "      \"US\",\n      includeMarkets,\n      anonymousLocales,\n      !!onHomePageRows,\n      anonymousRead,\n    )));\n  }\n  if (!selectedMarket) {\n",
    "      \"US\",\n      includeMarkets,\n      anonymousLocales,\n    )));\n  }\n  if (!selectedMarket) {\n"
  ]
];
 for(const [introduced,original] of contentionDelta){
   assert.equal(source.split(introduced).length,2,"Exact primary-contention localization delta required");
   source=source.replace(introduced,()=>original);
 }
 const delta=[
   ['import { ApiError, now } from "./service";\n','import { ApiError, now } from "./service";\nimport { selectedUiCatalog } from "./ui-catalog.server";\n'],
   ["  includeUiMessages = true,\n",""],
   ['    uiMessages: includeUiMessages ? (await import("./ui-catalog.server")).selectedUiCatalog(String(loc.locale)) : {},','    uiMessages: selectedUiCatalog(String(loc.locale)),']
 ];
 for(const [introduced,original] of delta){
   assert.equal(source.split(introduced).length,2,"Exact cold HTML display-only delta required");
   source=source.replace(introduced,original);
 }
 return source;
}
// PR993: reverse only the eight exact reader-recovery hunks, preserving both historical pins.
const readerRecoveryApiDelta=[
  [
    "} from \"../../storefront-strangler/legal-admin-owner-commands.server\";\nimport { saveTasteControls, loadTasteControls } from \"./discovery-intelligence.server\";\nimport { validateStoredEpub } from \"./stored-epub.server\";\nimport { EpubReadError, readReaderEpub } from \"./epub-limits\";\nimport { hasProductionQuarantineBusinessDb } from \"../../storefront-strangler/production-quarantine-owner\";\nimport { createAuth, resolvedIdentity } from \"./auth.server\";\nimport { settleErrorTelemetry } from \"./failclosed-error-telemetry\";\nimport { handleLegalContact } from \"./legal.server\";",
    "} from \"../../storefront-strangler/legal-admin-owner-commands.server\";\nimport { saveTasteControls, loadTasteControls } from \"./discovery-intelligence.server\";\nimport { validateStoredEpub } from \"./stored-epub.server\";\nimport { createAuth, resolvedIdentity } from \"./auth.server\";\nimport { settleErrorTelemetry } from \"./failclosed-error-telemetry\";\nimport { handleLegalContact } from \"./legal.server\";"
  ],
  [
    "    throw new ApiError(400, \"Please send valid JSON.\");\n  }\n}\nasync function boundedReaderEpub(response: Response, size?: number) {\n  try {\n    return await readReaderEpub(response, size);\n  } catch (error) {\n    if (error instanceof EpubReadError) throw new ApiError(error.status, error.message);\n    throw error;\n  }\n}\nexport async function bounded(response: Request | Response, max: number) {\n  const size = Number(response.headers.get(\"content-length\") || 0);\n  if (size > max) throw new ApiError(413, \"This file exceeds the size limit.\");\n  if (!response.body) throw new ApiError(400, \"The file was empty.\");\n  const reader = response.body.getReader();\n  let len = 0;",
    "    throw new ApiError(400, \"Please send valid JSON.\");\n  }\n}\nexport async function bounded(response: Request | Response, max: number) {\n  const size = Number(response.headers.get(\"content-length\") || 0);\n  if (size > max) throw new ApiError(413, \"This file is too large. The EPUB limit is 25 MB.\");\n  if (!response.body) throw new ApiError(400, \"The file was empty.\");\n  const reader = response.body.getReader();\n  let len = 0;"
  ],
  [
    "          `${sourceAsset.mimeType === \"text/html\" ? \"HTML\" : \"EPUB\"} source returned ${response.status}`,\n        );\n      }\n      const rawBytes =\n        sourceId === \"pg_us\"\n          ? await boundedReaderEpub(response)\n          : await bounded(response, 30 * 1024 * 1024);\n      let bytes = rawBytes,\n        contentHash = await sha256Hex(rawBytes),\n        canonicalizationVersion = sourceId === \"pg_us\" ? \"pgus-upstream-v1\" : \"\";",
    "          `${sourceAsset.mimeType === \"text/html\" ? \"HTML\" : \"EPUB\"} source returned ${response.status}`,\n        );\n      }\n      const rawBytes = await bounded(response, 30 * 1024 * 1024);\n      let bytes = rawBytes,\n        contentHash = await sha256Hex(rawBytes),\n        canonicalizationVersion = sourceId === \"pg_us\" ? \"pgus-upstream-v1\" : \"\";"
  ],
  [
    "  const cached = key && env.BUCKET ? await env.BUCKET.get(key) : null;\n  if (cached) {\n    try {\n      const bytes = await boundedReaderEpub(new Response(cached.body), cached.size);\n      await validateStoredEpub(bytes);\n      if (asset.sha256 && (await sha256Hex(bytes)) !== asset.sha256)\n        throw Error(\"Stored EPUB integrity mismatch.\");",
    "  const cached = key && env.BUCKET ? await env.BUCKET.get(key) : null;\n  if (cached) {\n    try {\n      const bytes = new Uint8Array(await bounded(new Response(cached.body), 25 * 1024 * 1024));\n      await validateStoredEpub(bytes);\n      if (asset.sha256 && (await sha256Hex(bytes)) !== asset.sha256)\n        throw Error(\"Stored EPUB integrity mismatch.\");"
  ],
  [
    "    );\n  const response = await fetchGutenbergEpub(asset.source_url, env, \"pg_us\");\n  if (!response.ok) throw new ApiError(502, \"The EPUB could not be downloaded. Please try again.\");\n  const bytes = await boundedReaderEpub(response);\n  try {\n    await validateStoredEpub(bytes);\n  } catch {",
    "    );\n  const response = await fetchGutenbergEpub(asset.source_url, env, \"pg_us\");\n  if (!response.ok) throw new ApiError(502, \"The EPUB could not be downloaded. Please try again.\");\n  const bytes = await bounded(response, 25 * 1024 * 1024);\n  try {\n    await validateStoredEpub(bytes);\n  } catch {"
  ],
  [
    "    const extended =\n      (await handleMusicProfiles(request, env, path, storefrontTerritory, identity(request))) ||\n      (await handleLiteraryProfiles(request, env, path, storefrontTerritory, identity(request))) ||\n      (await handlePipeline(\n        request,\n        env,\n        path,\n        identity(request)?.id || null,\n        storefrontTerritory,\n      )) ||\n      (await handleCommercialAudio(\n        request,\n        env,",
    "    const extended =\n      (await handleMusicProfiles(request, env, path, storefrontTerritory, identity(request))) ||\n      (await handleLiteraryProfiles(request, env, path, storefrontTerritory, identity(request))) ||\n      (await handlePipeline(request, env, path, identity(request)?.id || null)) ||\n      (await handleCommercialAudio(\n        request,\n        env,"
  ],
  [
    "        let sql =\n          \"SELECT rs.* FROM reading_states rs JOIN products p ON p.id=rs.product_id JOIN editions ed ON ed.id=p.edition_id WHERE rs.user_id=? AND rs.in_library=1 AND EXISTS (SELECT 1 FROM entitlements e WHERE e.user_id=rs.user_id AND e.product_id=rs.product_id AND e.status='active' AND (e.starts_at IS NULL OR e.starts_at<=?) AND (e.ends_at IS NULL OR e.ends_at>?) )\";\n        const binds: unknown[] = [user.id, now(), now()];\n        if (bookId) {\n          const product = await resolveProduct(db, bookId, user.id);\n          sql += \" AND rs.product_id=?\";\n          binds.push(product.id);\n        }\n        if (status !== \"all\") {\n          sql += \" AND rs.status=?\";\n          binds.push(status);",
    "        let sql =\n          \"SELECT rs.* FROM reading_states rs JOIN products p ON p.id=rs.product_id JOIN editions ed ON ed.id=p.edition_id WHERE rs.user_id=? AND rs.in_library=1 AND EXISTS (SELECT 1 FROM entitlements e WHERE e.user_id=rs.user_id AND e.product_id=rs.product_id AND e.status='active' AND (e.starts_at IS NULL OR e.starts_at<=?) AND (e.ends_at IS NULL OR e.ends_at>?) )\";\n        const binds: unknown[] = [user.id, now(), now()];\n        if (status !== \"all\") {\n          sql += \" AND rs.status=?\";\n          binds.push(status);"
  ],
  [
    "      const at = now();\n\n      if (product.source_name === \"gutenberg\") {\n        // In recovery mode the private owner itself verifies the exact source,\n        // asset, territory and withdrawal state. The general all-deny baseline\n        // intentionally cannot authorize this narrow existing-source recovery.\n        if (!hasProductionQuarantineBusinessDb(db)) {\n          const rights = await resolveProductRights(db, String(product.id), storefrontTerritory, {\n            salesChannel: \"retail\",\n            persist: true,\n            context: { source: \"public-domain-acquisition\", userId: user.id },\n          });\n          if (!rights.allowed)\n            throw new ApiError(404, \"This edition is not available in your storefront.\");\n        }\n        // The private legal owner checks the current positive jurisdictional\n        // proof and live canonical item before granting free library access.\n        await dispatchVerifiedFreeLibraryEntitlement(db, {",
    "      const at = now();\n\n      if (product.source_name === \"gutenberg\") {\n        const rights = await resolveProductRights(db, String(product.id), storefrontTerritory, {\n          salesChannel: \"retail\",\n          persist: true,\n          context: { source: \"public-domain-acquisition\", userId: user.id },\n        });\n        if (!rights.allowed)\n          throw new ApiError(404, \"This edition is not available in your storefront.\");\n        // The private legal owner checks the current positive jurisdictional\n        // proof and live canonical item before granting free library access.\n        await dispatchVerifiedFreeLibraryEntitlement(db, {"
  ]
];
// Exact PR1048 library transaction and unused import delta. Restore and
// verify the previous bytes before evaluating the historical writer proofs.
const readerTransactionDelta = [
  // PR1080. Reverse exactly the anonymous or authenticated author pagination argument.
  ["        await authorProfile(\n          database(env),\n          ref,\n          identity(request)?.id || null,\n          storefrontTerritory,\n          false,\n          Number(url.searchParams.get(\"page\") ?? 1),\n        ),", "        await authorProfile(database(env), ref, identity(request)?.id || null, storefrontTerritory),"],
  [
    "import { handleSocial, ensureReadingJourney, processAuthorSocialFanoutJobs } from \"./social.server\";\n",
    "import {\n  handleSocial,\n  recordReadingProgress,\n  ensureReadingJourney,\n  processAuthorSocialFanoutJobs,\n} from \"./social.server\";\n"
  ],
  [
    "        nextReview === String(old.legacy_review || \"\")\n          ? Number(old.review_migrated || 0)\n          : 0;\n      let save: Statement;\n      if (old) {\n        save = db\n          .prepare(\n            `UPDATE reading_states SET external_book_id=?,in_library=1,status=?,progress=?,cfi=?,legacy_shelves_json=?,legacy_rating=?,legacy_review=?,review_migrated=?,updated_at=?,version=version+1\n          WHERE user_id=? AND product_id=? AND version=? RETURNING version,updated_at`,\n          )\n          .bind(\n            sourceExternalId,\n            nextStatus,\n            handoffProgress,\n            handoffCfi,\n            JSON.stringify(legacyShelves),\n            nextRating,\n            nextReview,\n            reviewMigrated,\n            at,\n            user.id,\n            product.id,\n            currentVersion,\n          );\n      } else {\n        save = db\n          .prepare(\n            `INSERT INTO reading_states(user_id,product_id,external_book_id,in_library,status,progress,cfi,legacy_shelves_json,legacy_rating,legacy_review,review_migrated,updated_at,version)\n          VALUES(?,?,?,1,?,?,?,?,?,?,0,?,1) ON CONFLICT(user_id,product_id) DO NOTHING RETURNING version,updated_at`,\n          )\n          .bind(\n            user.id,\n            product.id,\n            sourceExternalId,\n            nextStatus,\n            handoffProgress,\n            handoffCfi,\n            JSON.stringify(legacyShelves),\n            nextRating,\n            nextReview,\n            at,\n          );\n      }\n      // D1 batches are atomic. Each dependent statement follows a required\n      // single-row write, so a lost optimistic update has no side effects.\n      const operations = [save];\n      const completionId =\n        nextStatus === \"finished\" && old?.status !== \"finished\" ? crypto.randomUUID() : null;\n      if (completionId)\n        operations.push(\n          db\n            .prepare(\n              \"INSERT INTO completion_events(id,user_id,product_id,external_book_id,finished_at) SELECT ?,?,?,?,? WHERE changes()=1\",\n            )\n            .bind(completionId, user.id, product.id, sourceExternalId, at),\n        );\n      operations.push(\n        db\n          .prepare(\n            \"INSERT INTO reading_progress_events(id,user_id,product_id,source,progress,cfi,chapter,occurred_at,dedupe_key) SELECT ?,?,?,'ebook',?,?,'',?,? WHERE changes()=1\",\n          )\n          .bind(\n            \"rpe_\" + crypto.randomUUID(),\n            user.id,\n            product.id,\n            handoffProgress,\n            handoffCfi,\n            at,\n            `ebook-progress:${user.id}:${product.id}:${currentVersion + 1}`,\n          ),\n      );\n      if (previewState && !previewState.converted_at)\n        operations.push(\n          db\n            .prepare(\n              \"UPDATE preview_states SET converted_at=?,updated_at=?,version=version+1 WHERE user_id=? AND product_id=? AND changes()=1 AND converted_at IS NULL\",\n            )\n            .bind(at, at, user.id, product.id),\n        );\n      const [written] = (await db.batch(operations)) as {\n        results: { version: number; updated_at: string }[];\n      }[];\n      const savedState = written.results[0];\n      if (!savedState)\n        throw new ApiError(\n          409,\n          \"Your reading position changed on another device. Reload before overwriting it.\",\n        );\n      const savedVersion = Number(savedState.version);\n      await recordSyncProjection(db, {\n        userId: user.id,\n        entityType: \"reading_position\",\n        entityId: String(product.id),\n        payload: {\n          productId: String(product.id),\n          externalBookId: sourceExternalId,\n          status: nextStatus,\n          progress: handoffProgress,\n          cfi: handoffCfi,\n        },\n        explicitVersion: savedVersion,\n      });\n",
    "        nextReview === String(old.legacy_review || \"\")\n          ? Number(old.review_migrated || 0)\n          : 0;\n      let savedState: any;\n      if (old) {\n        savedState = await db\n          .prepare(\n            `UPDATE reading_states SET external_book_id=?,in_library=1,status=?,progress=?,cfi=?,legacy_shelves_json=?,legacy_rating=?,legacy_review=?,review_migrated=?,updated_at=?,version=version+1\n          WHERE user_id=? AND product_id=? AND version=? RETURNING version,updated_at`,\n          )\n          .bind(\n            sourceExternalId,\n            nextStatus,\n            handoffProgress,\n            handoffCfi,\n            JSON.stringify(legacyShelves),\n            nextRating,\n            nextReview,\n            reviewMigrated,\n            at,\n            user.id,\n            product.id,\n            currentVersion,\n          )\n          .first<any>();\n      } else {\n        savedState = await db\n          .prepare(\n            `INSERT INTO reading_states(user_id,product_id,external_book_id,in_library,status,progress,cfi,legacy_shelves_json,legacy_rating,legacy_review,review_migrated,updated_at,version)\n          VALUES(?,?,?,1,?,?,?,?,?,?,0,?,1) ON CONFLICT(user_id,product_id) DO NOTHING RETURNING version,updated_at`,\n          )\n          .bind(\n            user.id,\n            product.id,\n            sourceExternalId,\n            nextStatus,\n            handoffProgress,\n            handoffCfi,\n            JSON.stringify(legacyShelves),\n            nextRating,\n            nextReview,\n            at,\n          )\n          .first<any>();\n      }\n      if (!savedState)\n        throw new ApiError(\n          409,\n          \"Your reading position changed on another device. Reload before overwriting it.\",\n        );\n      const savedVersion = Number(savedState.version);\n      const operations = [];\n      const completionId =\n        nextStatus === \"finished\" && old?.status !== \"finished\" ? crypto.randomUUID() : null;\n      if (completionId)\n        operations.push(\n          db\n            .prepare(\n              \"INSERT INTO completion_events(id,user_id,product_id,external_book_id,finished_at) VALUES(?,?,?,?,?)\",\n            )\n            .bind(completionId, user.id, product.id, sourceExternalId, at),\n        );\n      if (previewState && !previewState.converted_at)\n        operations.push(\n          db\n            .prepare(\n              \"UPDATE preview_states SET converted_at=?,updated_at=?,version=version+1 WHERE user_id=? AND product_id=?\",\n            )\n            .bind(at, at, user.id, product.id),\n        );\n      if (operations.length) await db.batch(operations);\n      await recordSyncProjection(db, {\n        userId: user.id,\n        entityType: \"reading_position\",\n        entityId: String(product.id),\n        payload: {\n          productId: String(product.id),\n          externalBookId: sourceExternalId,\n          status: nextStatus,\n          progress: handoffProgress,\n          cfi: handoffCfi,\n        },\n        explicitVersion: savedVersion,\n      });\n      await recordReadingProgress(db, user.id, String(product.id), {\n        source: \"ebook\",\n        progress: handoffProgress,\n        cfi: handoffCfi,\n        at,\n        dedupeKey: `ebook-progress:${user.id}:${product.id}:${savedVersion}`,\n      });\n"
  ]
];
export function reverseReaderRecoveryApiDelta(bytes){
  for(const [introduced,original] of [...readerTransactionDelta,...readerRecoveryApiDelta]){
    assert.equal(bytes.split(introduced).length,2,"Reader recovery source delta drifted");
    bytes=bytes.replace(introduced,original);
  }
  return bytes;
}
// Reconcile only the visibility of existing helpers used by the recovery path.
// Removing these exact export keywords must reproduce the reviewed bytes.
export function reverseProductionRecoveryExports(path,source) {
 const names=path==="src/features/fore/api.server.ts"?["async function bounded(","async function fetchGutenbergEpub("]:["function buildSqlFilters(","function d1Sort("];
 for(const name of names){
   const introduced="export "+name;
   assert.equal(source.split(introduced).length,2,"Exact recovery helper export required");
   source=source.replace(introduced,name);
 }
 return source;
}
export function expectedCurrentOwnerIntegrationHash(path,historicalSha256) {
 assert.match(path,/^(?:src|scripts)\/[a-zA-Z0-9_./-]+\.[a-z]+$/);
 assert.match(historicalSha256,/^[a-f0-9]{64}$/,"Historical SHA receipt must remain valid");
 // Exact reversible extension only: reconstruct the immutable reviewed bytes
 // before accepting their current hash. This is not a new source attestation.
 const reverse=path==="src/features/fore/commerce.server.ts"?reverseProductionQuarantineCommerceDelta:
   path==="src/storefront-strangler/legal-authority.worker.ts"?reverseProductionQuarantineDelta:
   path==="src/features/fore/localization.server.ts"?reverseColdHtmlLocalizationDelta:
   path==="src/features/fore/api.server.ts"?source=>reverseProductionRecoveryExports(path,reverseReaderRecoveryApiDelta(reverseApiCatalogTitleDelta(source))):
   path==="src/features/fore/search.server.ts"?source=>reverseProductionRecoveryExports(path,reverseSearchAvailabilityRowsDelta(source)):null;
 if(reverse){
   const source=readFileSync(path,"utf8"),sha=s=>createHash("sha256").update(s).digest("hex");
   assert.equal(sha(reverse(source)),integrated[path],"Reversible delta must reconstruct the exact reviewed source");
   return sha(source);
 }
 return integrated[path]||historicalSha256;
}
export const currentOwnerIntegrationSourcePins=integrated;
