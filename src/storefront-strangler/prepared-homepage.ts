import { HomepageReadWindow } from "./homepage-read-window";
import { shelfSource } from "../lib/shelf-version";
import {
  presentationDigest,
  presentationDigestPattern,
  presentationSchema,
  presentationPrimary,
} from "../lib/first-paint-presentation-receipt";
import {
  checkedOwnerFirstPaintInput,
  ownerFirstPaintReadDb,
  type OwnerFirstPaintEnv,
} from "./owner-first-paint";
import { checkedOwnerFirstPaintBootstrap } from "./owner-first-paint-html";
import { recoveryHomepageCatalog, type ShelfSource } from "./production-quarantine-metadata";
import { homepageBootstrap } from "./production-recovery-first-paint";
import {
  recoveryFreeSql,
  filterCurrentRecoveryRows,
  type RecoveryDbRow,
  type RecoveryEnv,
  type RecoveryPresentationRow,
} from "./production-existing-free-recovery";
import { baselineClock } from "./current-legal-owner-baseline";
import { marketIsWithdrawn } from "./market-authority-core";
import type { AuthoritySql } from "./legal-authority-core";
import { isShelfTerritory, rightsTerritory } from "./territory-shelf";

type Model = Omit<ShelfSource, "allowed"> & { signature: string; body: string; digest: string };
type Row = RecoveryDbRow & { ce: string; cr: number; le: string; lr: number };

// Retain only public presentation bytes and a comparison key. No private asset keys or grants.
// Compare precisely the fields used to project the authorized public DTO.
function signature(rows: RecoveryPresentationRow[]) {
  return JSON.stringify(
    rows
      .map((r) => [
        r.productId,
        r.publicId,
        r.sourceId,
        r.editionId,
        r.downloadable,
        r.grantId,
        r.currency,
        r.versionNumber,
        r.readingState,
      ])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  );
}

// Keep rights, offer windows and both generation counters in ONE current
// primary statement. A sentinel row distinguishes an empty grant set from
// an absent revision. Durable vetoes remain synchronous in the original DO.
const currentSql =
  "WITH eligible AS MATERIALIZED (" +
  recoveryFreeSql.replace("__IDS__", "SELECT value FROM json_each(?)") +
  ") SELECT c.epoch ce,c.revision cr,l.epoch le,l.revision lr,e.* FROM cove_query_revision c CROSS JOIN cove_homepage_localization_revision l LEFT JOIN eligible e ON 1 WHERE c.singleton=1 AND l.singleton=1";

export class PreparedHomepage {
  private windows = new HomepageReadWindow<{
    results: Row[];
    timing: { calls: number; bindingMs: number; sqlMs: number; statements: number };
  }>();
  private models = new Map<string, Model>();
  async read(env: RecoveryEnv, sql: AuthoritySql, raw: string) {
    const began = performance.now();
    if (typeof raw !== "string" || raw.length > 4096) throw Error("invalid_shelf_input");
    const { digest: previous, ...rest } = JSON.parse(raw);
    const input = checkedOwnerFirstPaintInput(rest);
    const { country, language, nonce } = input;
    if (
      !isShelfTerritory(country) ||
      !(
        previous === null ||
        (typeof previous === "string" && presentationDigestPattern.test(previous))
      )
    )
      throw Error("invalid_shelf_scope");
    const key = JSON.stringify([country, language]);
    const cached = this.models.get(key);
    const clock = baselineClock(sql);
    const metrics = { calls: 0, statements: 0, bindingMs: 0, sqlMs: 0 };
    const respond = (digest: string, body: string) => {
      const now = baselineClock(sql);
      if (
        clock.ownerEpoch !== now.ownerEpoch ||
        clock.withdrawalSequence !== now.withdrawalSequence
      )
        throw Error("shelf_authority_changed");
      const same = digest === previous;
      return Response.json(
        {
          schema: presentationSchema,
          nonce,
          country,
          primaryId: presentationPrimary,
          digest,
          same,
          body: same ? null : JSON.stringify({ ...JSON.parse(body), at: Date.now() }),
        },
        {
          headers: {
            "cache-control": "no-store",
            "x-cove-shelf-source": shelfSource,
            "x-cove-shelf-protocol": "direct-v1",
            "server-timing": `cove_owner_primary;dur=0, cove_owner_d1;dur=${metrics.bindingMs.toFixed(1)}, cove_owner_sql;dur=${metrics.sqlMs.toFixed(1)}, cove_owner_calls;dur=${metrics.calls}, cove_owner_handler;dur=${(performance.now() - began).toFixed(1)}`,
          },
        },
      );
    };
    if (
      cached &&
      env.COVE_HOMEPAGE_LOCALIZATION_REVISION_ENABLED === "1" &&
      !marketIsWithdrawn(sql, country)
    ) {
      // Model identity partitions requests by territory, language, and publication.
      // Keep per-caller clocks, nonce, response digest and synchronous vetoes outside the window.
      const { results, timing } = await this.windows.read(cached, async () => {
        const timing = { calls: 0, statements: 0, bindingMs: 0, sqlMs: 0 };
        const db = ownerFirstPaintReadDb(
          env.PRIMARY_DB as NonNullable<OwnerFirstPaintEnv["PRIMARY_DB"]>,
          timing,
          false,
          "homepage-authority",
          nonce,
        );
        const at = new Date().toISOString();
        const { results } = await db
          .prepare(currentSql)
          .bind(
            JSON.stringify(cached.ids),
            rightsTerritory(country),
            at,
            at,
            at,
            at,
            at,
            at,
            at,
            at,
          )
          .all<Row>();
        return { results, timing };
      });
      Object.assign(metrics, timing);
      const rev = results[0];
      if (!rev) throw Error("shelf_generation_missing");
      if (
        rev.ce === cached.catalog.epoch &&
        rev.cr === cached.catalog.revision &&
        rev.le === cached.locale.epoch &&
        rev.lr === cached.locale.revision
      ) {
        const current = filterCurrentRecoveryRows(
          sql,
          country,
          clock,
          results.filter((x) => x.productId !== null),
          true,
        );
        if (signature(current) === cached.signature) return respond(cached.digest, cached.body);
      }
      if (this.models.get(key) === cached) this.models.delete(key);
    }
    let source: ShelfSource | undefined;
    const response = await recoveryHomepageCatalog(
      env,
      sql,
      { territory: country, language, trace: nonce, includeUiMessages: false },
      (value) => {
        source = value;
      },
    );
    if (!response.ok) throw Error("shelf_publication_denied");
    const data = await response.json();
    for (const k of Object.keys(metrics) as (keyof typeof metrics)[]) metrics[k] += data.metrics[k];
    if (data.context?.rightsCountry !== country) throw Error("shelf_country_mismatch");
    const body = JSON.stringify(homepageBootstrap(data.context, data.catalog));
    const digest = await presentationDigest(checkedOwnerFirstPaintBootstrap({ country, body }));
    const reply = respond(digest, body);
    if (source && body.length <= 131072) {
      const { allowed, ...revision } = source;
      // Bounded (<=128 KiB each). Every country now has a shelf, so keep
      // enough recent country/language models to avoid rebuild churn.
      if (this.models.size >= 32) this.models.delete(this.models.keys().next().value!);
      this.models.set(key, { ...revision, signature: signature(allowed), body, digest });
    }
    return reply;
  }
}
