/* eslint-disable prettier/prettier -- Compact, exact SQL fixture and bound adapter. */
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {copyCatalogQueryTick,queryTables,candidatePageSql} from "./release/catalog-query-candidate.mjs";
const schema=readFileSync("infra/catalog-query/0001_candidate.sql","utf8");
function adapter(db){
  function prepare(sql,args=[]){
    const stmt=db.prepare(sql);
    return {bind:(...a)=>prepare(sql,a),async all(){return {success:true,results:stmt.all(...args),meta:{changes:0,rows_written:0}}},async run(){return {success:true,meta:{changes:Number(stmt.run(...args).changes)}}},execute(){return {success:true,meta:{changes:Number(stmt.run(...args).changes)}}}};
  }
  return {prepare,async batch(stmts){db.exec("BEGIN");try{const out=stmts.map(s=>s.execute());db.exec("COMMIT");return out;}catch(e){db.exec("ROLLBACK");throw e;}}};
}
test("bounded public-only copy resumes exactly and rebuilds the full FTS token corpus",async()=>{
  const source=new DatabaseSync(":memory:"),target=new DatabaseSync(":memory:");
  source.exec(schema);target.exec(schema);
  source.exec("ALTER TABLE asset_versions ADD COLUMN asset_id TEXT");
  source.exec(`
    INSERT INTO products VALUES('prd_gutenberg_1','ed_gutenberg_1','ebook','active','gutenberg','1','p1'),('private','ed_private','ebook','active','upload','x','p-private');
    INSERT INTO editions VALUES('ed_gutenberg_1',NULL,'Austen','en','available',NULL,NULL,NULL,NULL,NULL),('ed_private',NULL,'Secret','en','available',NULL,NULL,NULL,NULL,NULL);
    INSERT INTO contributors VALUES('c','Jane Austen'),('secret','Private Author');
    INSERT INTO edition_contributors VALUES('ed_gutenberg_1','c','author',0),('ed_private','secret','author',0);
    INSERT INTO categories VALUES('cat','Fiction');
    INSERT INTO edition_categories VALUES('ed_gutenberg_1','cat',0);
    INSERT INTO edition_languages VALUES('ed_gutenberg_1','en','content');
    INSERT INTO digital_assets VALUES('cover','ed_gutenberg_1','cover','v1');
    INSERT INTO asset_versions(id,source_url,asset_id) VALUES('v1','https://www.gutenberg.org/cache/epub/1/pg1.cover.medium.jpg','cover');
    INSERT INTO catalog_search_documents VALUES('prd_gutenberg_1','1','Austen','','Jane Austen','','','','Fiction','classic','long description','available',0,'USD',0,0,0,'2026-01-01','2026-01-01',NULL,NULL,1,2,3,4,5,6);
    INSERT INTO catalog_search_documents VALUES('private','x','Secret','','Private','','','','','','private text','available',0,'USD',0,0,0,'2026-01-01','2026-01-01',NULL,NULL,0,0,0,0,0,0);
  `);
  const a=adapter(source),b=adapter(target);
  const first=await copyCatalogQueryTick(a,b,{maxPages:1});
  assert.equal(first.state,"building");
  assert.equal(target.prepare("SELECT COUNT(*) n FROM products").get().n,1);
  assert.equal(target.prepare("SELECT state FROM cove_query_build").get().state,"building");
  const second=await copyCatalogQueryTick(a,b,{maxPages:80});
  assert.equal(second.state,"copied");
  assert.equal(target.prepare("SELECT COUNT(*) n FROM cove_query_copy_progress WHERE complete=1").get().n,queryTables.length);
  assert.deepEqual(target.prepare("SELECT product_id FROM catalog_search_fts WHERE catalog_search_fts MATCH 'austen'").all().map(x=>x.product_id),["prd_gutenberg_1"]);
  assert.equal(target.prepare("SELECT COUNT(*) n FROM catalog_search_fts").get().n,1);
  assert.equal(target.prepare("SELECT COUNT(*) n FROM contributors WHERE id='secret'").get().n,0);
  assert.equal(target.prepare("SELECT source_url FROM asset_versions").get().source_url,"https://www.gutenberg.org/cache/epub/1/pg1.cover.medium.jpg");
  assert.equal((await copyCatalogQueryTick(a,b)).state,"copied");
  assert.throws(()=>target.prepare("INSERT INTO cove_query_copy_guard VALUES('wrong','products','null',0)").run(),/lease lost/);
  assert.throws(()=>candidatePageSql({table:"auth_accounts"},null),/bad_cursor/);
});
