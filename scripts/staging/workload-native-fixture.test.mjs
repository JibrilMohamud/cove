/* eslint-disable prettier/prettier -- Synthetic fixture validation. */
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {seedBatch,DIMENSIONS,ACTIVITY_SOURCE_SCHEMA,DOCUMENTS} from "./workload-native-fixture.mjs";
test("hosted fixture uses the exact relational schema and bounded disjoint ranges",()=>{
  const db=new DatabaseSync(":memory:");
  db.exec(readFileSync("infra/catalog-query/0001_candidate.sql","utf8"));
  db.exec(DIMENSIONS);db.exec(ACTIVITY_SOURCE_SCHEMA);
  db.exec(seedBatch(1,2000));db.exec(seedBatch(1,2000));db.exec(seedBatch(2001,2010));db.exec(seedBatch(DOCUMENTS,DOCUMENTS));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM catalog_search_documents").get().n,2011);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM catalog_search_fts").get().n,2011);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM edition_taxonomy_nodes").get().n,2011);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM series_memberships").get().n,201);
  db.exec(seedBatch(2011,2020).split(";")[0]+";");
  db.exec(seedBatch(2011,2020));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM catalog_search_fts").get().n,2021);
  assert.throws(()=>seedBatch(1,DOCUMENTS));
  assert.throws(()=>seedBatch(0,1));
  db.close();
});
