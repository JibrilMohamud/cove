/* eslint-disable prettier/prettier -- Account-pinned detached target; reuse the exact reviewed public projection. */
import * as legacy from "./real-catalog-copy-plan.mjs";
export {source,maxBytes,pageLimit,mustBeEmpty,forbiddenSourceRows,readSql,insertSql} from "./real-catalog-copy-plan.mjs";
export const sourceAccount="d26430caa63ec55f6612e32f36aca5e9";
export const account="f51e8ccbc394e2d6016ff8c2c303d54b";
export const target="3d7cea65-e91b-47b7-8496-2af60ae44d82";
export const targetName="cove-real-catalog-snapshot-20261125";
// Categories are catalog rows, not migration-seeded reference rows. Copy the
// public bookshelf projection before any edition/category relationships.
export const plan=[{table:"categories",keys:["id"],columns:["id","scheme","code","name","parent_id"],filter:"1=1",redact:{}},...legacy.plan];
export const initialTables=legacy.initialTables.filter(t=>t!=="categories");
export function validateRows(item,rows){
  legacy.validateRows(item,rows);
  if(item.table==="categories"&&rows.some(r=>r[1]!=="gutenberg-bookshelf"||r[4]!==null))throw Error("Unreviewed category hierarchy or scheme");
}
// The dedicated snapshot has no external search consumer. Its actual INSERT
// trigger creates these nonauthorizing D1 indexing hints; never copy or clear
// foreign products, deletes, retries, errors or non-D1 backend work.
export const generatedSearchOutboxPredicate="operation='upsert' AND attempts=0 AND last_error='' AND EXISTS (SELECT 1 FROM products p JOIN catalog_search_documents d ON d.product_id=p.id WHERE p.id=search_index_outbox.product_id AND p.source_name='gutenberg')";
