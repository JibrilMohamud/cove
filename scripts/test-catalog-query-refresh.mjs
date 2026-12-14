/* eslint-disable prettier/prettier -- native SQLite regression fixture */
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {refreshCatalogQueryTick,SUMMARY_SELECT} from "./release/catalog-query-refresh.mjs";
const file=n=>readFileSync("infra/catalog-query/"+n,"utf8");
const schema=file("0001_candidate.sql"),summary=file("0004_candidate_summary.sql");
function adapter(db,{before=()=>{},after=()=>{},primary=true}={}){
  function prepare(sql,args=[]){
    const s=db.prepare(sql);
    return {bind:(...a)=>prepare(sql,a),async all(){
      before(sql);const results=s.all(...args);after(sql);
      return {success:true,results,meta:{changes:0,rows_written:0,served_by_primary:primary}};
    },async run(){return this.execute();},execute(){return {success:true,meta:{changes:Number(s.run(...args).changes)}}}};
  }
  const a={prepare,async batch(items){db.exec("BEGIN");try{const results=items.map(x=>x.execute());db.exec("COMMIT");return results;}catch(e){db.exec("ROLLBACK");throw e;}},withSession(mode){assert.equal(mode,"first-primary");return a;}};
  return a;
}
function fixture(populate=()=>{}){
  const s=new DatabaseSync(":memory:"),t=new DatabaseSync(":memory:");
  for(const db of [s,t]){
    db.exec(schema);
    db.exec(`
      INSERT INTO products VALUES('prd_gutenberg_1','ed_gutenberg_1','ebook','active','gutenberg','1','p1');
      INSERT INTO editions VALUES('ed_gutenberg_1',NULL,'Old','en','available','press',NULL,NULL,NULL,NULL);
      INSERT INTO publishers VALUES('press','Public Press');
      INSERT INTO categories VALUES('c','Fiction');
      INSERT INTO edition_categories VALUES('ed_gutenberg_1','c',0);
      INSERT INTO edition_languages VALUES('ed_gutenberg_1','en','content');
      INSERT INTO catalog_search_documents VALUES('prd_gutenberg_1','1','Old','','Jane Austen','','','','Fiction','classic','description','available',0,'USD',0,0,0,'2026-01-01','2026-01-01',NULL,NULL,1,2,3,4,5,6);
    `);
  }
  populate(s);populate(t);
  s.exec("ALTER TABLE asset_versions ADD COLUMN asset_id TEXT");
  s.exec(file("0002_source_revision.sql"));
  s.exec(file("0006_source_document_delta.sql"));
  t.exec(summary);
  t.prepare("UPDATE cove_query_build SET state='verified',source_epoch=?,source_revision=0,verified_at=1").run(s.prepare("SELECT epoch FROM cove_query_revision").get().epoch);
  t.exec(file("0003_candidate_seal.sql"));t.exec(file("0005_revision_refresh.sql"));t.exec(file("0007_target_document_delta.sql"));t.exec(file("0009_language_category_summary.sql"));
  return {s,t,a:adapter(s),b:adapter(t)};
}
async function finish(a,b,maxPages=2){
  for(let i=0;i<140;i++){
    const r=await refreshCatalogQueryTick(a,b,{maxPages});
    assert.ok(r.pages<=maxPages);
    if(r.state==="published")return r;
  }
  assert.fail("bounded refresh did not publish");
}
test("current generation remains sealed; source mutation rebuilds exact public corpus, FTS and summary",async()=>{
  const {s,t,a,b}=fixture();
  assert.equal(summary.split("CREATE TABLE cove_query_summary AS\n")[1].split(";\n")[0],SUMMARY_SELECT);
  assert.equal((await refreshCatalogQueryTick(a,b)).state,"current");
  assert.throws(()=>t.exec("UPDATE products SET storefront_status='inactive'"),/immutable/);
  assert.throws(()=>t.exec("DELETE FROM cove_query_summary"),/immutable summary/);
  s.exec(`
    UPDATE editions SET title='New' WHERE id='ed_gutenberg_1';
    UPDATE catalog_search_documents SET title='New' WHERE product_id='prd_gutenberg_1';
    INSERT INTO products VALUES('prd_gutenberg_2','ed_gutenberg_2','ebook','active','gutenberg','2','p2'),('private','private-ed','ebook','active','upload','x','private');
    INSERT INTO editions VALUES('ed_gutenberg_2',NULL,'Hidden','en','available',NULL,NULL,NULL,NULL,NULL),('private-ed',NULL,'Private','en','available','secret',NULL,NULL,NULL,NULL);
    INSERT INTO publishers VALUES('secret','Private Publisher');
    INSERT INTO categories VALUES('secret','Private category');
    INSERT INTO edition_categories VALUES('private-ed','secret',0);
    INSERT INTO catalog_search_documents VALUES('prd_gutenberg_2','2','Hidden','','','','','','','','','available',1,'USD',0,0,0,'2026-01-01','2026-01-01',NULL,NULL,0,0,0,0,0,0);
  `);
  const first=await refreshCatalogQueryTick(a,b,{maxPages:1});
  assert.equal(first.state,"clear");
  assert.equal(t.prepare("SELECT state FROM cove_query_build").get().state,"building");
  const published=await finish(a,b);
  assert.equal(published.revision,s.prepare("SELECT revision FROM cove_query_revision").get().revision);
  assert.equal(t.prepare("SELECT COUNT(*) n FROM products").get().n,2);
  assert.equal(t.prepare("SELECT title FROM editions WHERE id='ed_gutenberg_1'").get().title,"New");
  assert.equal(t.prepare("SELECT COUNT(*) n FROM publishers WHERE id='secret'").get().n,0);
  assert.equal(t.prepare("SELECT COUNT(*) n FROM categories WHERE id='secret'").get().n,0);
  assert.equal(t.prepare("SELECT COUNT(*) n FROM catalog_search_fts WHERE catalog_search_fts MATCH 'new'").get().n,1);
  assert.equal(t.prepare("SELECT COUNT(*) n FROM catalog_search_fts WHERE catalog_search_fts MATCH 'old OR hidden'").get().n,0);
  assert.equal(t.prepare("SELECT total FROM cove_query_summary").get().total,1);
  assert.throws(()=>t.exec("DELETE FROM products"),/immutable/);
  assert.equal((await refreshCatalogQueryTick(a,b)).state,"current");
  s.exec("DELETE FROM catalog_search_documents; DELETE FROM products; DELETE FROM editions");
  await finish(a,b,8);
  assert.equal(t.prepare("SELECT COUNT(*) n FROM products").get().n,0);
  assert.equal(t.prepare("SELECT COUNT(*) n FROM catalog_search_fts").get().n,0);
  assert.equal(t.prepare("SELECT total FROM cove_query_summary").get().total,0);
  s.close();t.close();
});
test("source moves during copy; next tick discards stale work and publishes the newer revision",async()=>{
  const {s,t,a,b}=fixture();
  s.exec("UPDATE editions SET title='intermediate'");
  let changed=false;
  const racing=adapter(s,{after(sql){if(!changed&&sql.startsWith('SELECT "id","edition_id"')){changed=true;s.exec("UPDATE editions SET title='final'");}}});
  for(let i=0;i<100&&!changed;i++)await refreshCatalogQueryTick(racing,b,{maxPages:2});
  assert.ok(changed);
  assert.equal(t.prepare("SELECT state FROM cove_query_build").get().state,"building");
  await finish(a,b,8);
  assert.equal(t.prepare("SELECT title FROM editions").get().title,"final");
  s.close();t.close();
});
test("replica receipts, concurrent lease and stale guard fail closed",async()=>{
  const {s,t,b}=fixture();
  await assert.rejects(refreshCatalogQueryTick(adapter(s,{primary:false}),b),/read_receipt/);
  assert.equal(t.prepare("SELECT state FROM cove_query_build").get().state,"verified");
  t.exec("UPDATE cove_query_refresh SET lease_token='other',lease_until=9007199254740000");
  assert.equal((await refreshCatalogQueryTick(adapter(s),b)).state,"busy");
  assert.throws(()=>t.exec("INSERT INTO cove_query_refresh_guard VALUES('wrong','idle',0,'null',0)"),/lease or checkpoint lost/);
  s.close();t.close();
});

test("an equal-count corrupt FTS corpus cannot be published",async()=>{
  const {s,t,a,b}=fixture();
  s.exec("UPDATE editions SET title='New'; UPDATE catalog_search_documents SET title='New'");
  for(let i=0;i<140;i++){
    const r=await refreshCatalogQueryTick(a,b,{maxPages:1});
    if(r.state==="publish")break;
  }
  assert.equal(t.prepare("SELECT phase FROM cove_query_refresh").get().phase,"publish");
  t.exec("UPDATE catalog_search_fts SET title='Corrupt'");
  await assert.rejects(refreshCatalogQueryTick(a,b),/fts_content_mismatch/);
  assert.equal(t.prepare("SELECT state FROM cove_query_build").get().state,"building");
  s.close();t.close();
});

test("identity-preserving document updates publish atomically without full catalog rebuild",async()=>{
  const {s,t,a,b}=fixture();
  s.exec("UPDATE catalog_search_documents SET title='New',fore_bestseller_score=10");
  s.exec("UPDATE catalog_search_documents SET description='changed'");
  const r=await refreshCatalogQueryTick(a,b,{maxPages:1});
  assert.equal(r.state,"delta-published");
  assert.equal(r.documents,1);
  assert.equal(r.revisions,2);
  assert.equal(t.prepare("SELECT source_revision FROM cove_query_build").get().source_revision,2);
  assert.equal(t.prepare("SELECT title FROM catalog_search_documents").get().title,"New");
  assert.equal(t.prepare("SELECT COUNT(*) n FROM catalog_search_fts WHERE catalog_search_fts MATCH 'new'").get().n,1);
  assert.equal(t.prepare("SELECT COUNT(*) n FROM catalog_search_fts WHERE catalog_search_fts MATCH 'old'").get().n,0);
  s.exec("UPDATE catalog_search_documents SET suppressed=1");
  assert.equal((await refreshCatalogQueryTick(a,b)).state,"delta-published");
  assert.equal(t.prepare("SELECT total FROM cove_query_summary").get().total,0);
  assert.equal(t.prepare("SELECT COUNT(*) n FROM catalog_search_fts").get().n,0);
  s.exec("UPDATE catalog_search_documents SET suppressed=0");
  assert.equal((await refreshCatalogQueryTick(a,b)).state,"delta-published");
  assert.equal(t.prepare("SELECT total FROM cove_query_summary").get().total,1);
  s.close();t.close();
});
test("journal gaps, structural changes and identifier changes cannot use delta",async()=>{
  for(const mutation of ["UPDATE editions SET title='New'","UPDATE catalog_search_documents SET external_book_id='different'","UPDATE catalog_search_documents SET rowid=rowid+10","UPDATE catalog_search_documents SET title='New'; DELETE FROM cove_query_document_delta"]){
    const {s,t,a,b}=fixture();s.exec(mutation);
    assert.equal((await refreshCatalogQueryTick(a,b,{maxPages:1})).state,"clear");
    assert.equal(t.prepare("SELECT state FROM cove_query_build").get().state,"building");
    s.close();t.close();
  }
});
test("delta verification aborts the whole transaction on wrong FTS output",async()=>{
  const {s,t,a,b}=fixture();
  t.exec("DROP TRIGGER cove_query_fts_insert");
  s.exec("UPDATE catalog_search_documents SET title='New'");
  await assert.rejects(refreshCatalogQueryTick(a,b),/catalog delta exact verification failed/);
  assert.equal(t.prepare("SELECT state FROM cove_query_build").get().state,"verified");
  assert.equal(t.prepare("SELECT source_revision FROM cove_query_build").get().source_revision,0);
  assert.equal(t.prepare("SELECT title FROM catalog_search_documents").get().title,"Old");
  assert.equal(t.prepare("SELECT COUNT(*) n FROM catalog_search_fts WHERE catalog_search_fts MATCH 'old'").get().n,1);
  s.close();t.close();
});

test("bounded delta at 82,247-document synthetic catalog scale",async()=>{
  const {s,t,a,b}=fixture(db=>db.exec(`
    BEGIN;
    WITH RECURSIVE n(i) AS (SELECT 2 UNION ALL SELECT i+1 FROM n WHERE i<82247)
    INSERT INTO products SELECT 'prd_gutenberg_'||i,'ed_gutenberg_'||i,'ebook','active','gutenberg',CAST(i AS TEXT),'p'||i FROM n;
    INSERT INTO editions SELECT edition_id,NULL,'Synthetic '||source_external_id,'en','available','press',NULL,NULL,NULL,NULL FROM products WHERE id<>'prd_gutenberg_1';
    INSERT INTO edition_categories SELECT edition_id,'c',0 FROM products WHERE id<>'prd_gutenberg_1';
    INSERT INTO edition_languages SELECT edition_id,'en','content' FROM products WHERE id<>'prd_gutenberg_1';
    INSERT INTO catalog_search_documents SELECT id,source_external_id,'Synthetic '||source_external_id,'','Author','','','','Fiction','classic','synthetic description','available',0,'USD',0,0,0,'2026-01-01','2026-01-01',NULL,NULL,1,2,3,4,5,6 FROM products WHERE id<>'prd_gutenberg_1';
    COMMIT;
  `));
  s.exec("UPDATE catalog_search_documents SET title='Updated unique',suppressed=1 WHERE product_id='prd_gutenberg_82247'");
  s.exec("UPDATE catalog_search_documents SET title='Updated visible' WHERE product_id='prd_gutenberg_82246'");
  const start=performance.now(),r=await refreshCatalogQueryTick(a,b,{maxPages:1});
  const elapsed=performance.now()-start;
  assert.equal(r.state,"delta-published");
  assert.equal(r.documents,2);
  assert.equal(t.prepare("SELECT COUNT(*) n FROM catalog_search_documents").get().n,82247);
  assert.equal(t.prepare("SELECT COUNT(*) n FROM catalog_search_fts").get().n,82246);
  assert.equal(t.prepare("SELECT total FROM cove_query_summary").get().total,82246);
  assert.equal(t.prepare("SELECT COUNT(*) n FROM catalog_search_fts WHERE catalog_search_fts MATCH 'updated'").get().n,1);
  assert.deepEqual(t.prepare("SELECT product_id,title,suppressed FROM catalog_search_documents ORDER BY product_id").all(),s.prepare("SELECT product_id,title,suppressed FROM catalog_search_documents ORDER BY product_id").all());
  console.log("COVE_SYNTHETIC_DELTA "+JSON.stringify({documents:82247,changed:r.documents,elapsedMs:Math.round(elapsed)}));
  s.close();t.close();
});
test("source changes after journal capture cannot publish the captured delta",async()=>{
  const {s,t,b}=fixture();
  s.exec("UPDATE catalog_search_documents SET title='First'");
  let changed=false;
  const racing=adapter(s,{after(sql){if(!changed&&sql.startsWith('SELECT "product_id","external_book_id"')){changed=true;s.exec("UPDATE catalog_search_documents SET title='Second'");}}});
  assert.equal((await refreshCatalogQueryTick(racing,b)).state,"source-changed");
  assert.ok(changed);
  assert.equal(t.prepare("SELECT source_revision FROM cove_query_build").get().source_revision,0);
  assert.equal((await refreshCatalogQueryTick(adapter(s),b)).state,"delta-published");
  assert.equal(t.prepare("SELECT title FROM catalog_search_documents").get().title,"Second");
  s.close();t.close();
});

test("language category materialization exactly matches self-excluding scope, case normalization, overlap and suppression",async()=>{
  const {s,t,a,b}=fixture(db=>{
    db.exec(`
      INSERT INTO products VALUES('prd_gutenberg_2','ed_gutenberg_2','ebook','active','gutenberg','2','p2'),('prd_gutenberg_3','ed_gutenberg_3','ebook','active','gutenberg','3','p3');
      INSERT INTO editions VALUES('ed_gutenberg_2',NULL,'Second','en','available','press',NULL,NULL,NULL,NULL),('ed_gutenberg_3',NULL,'Suppressed','en','available','press',NULL,NULL,NULL,NULL);
      INSERT INTO categories VALUES('b','Other');
      INSERT INTO edition_categories VALUES('ed_gutenberg_1','b',1),('ed_gutenberg_2','c',0),('ed_gutenberg_3','c',0);
      INSERT INTO edition_languages VALUES('ed_gutenberg_1','EN','original'),('ed_gutenberg_1','fr','original'),('ed_gutenberg_2','en','content'),('ed_gutenberg_3','en','content');
      INSERT INTO catalog_search_documents SELECT 'prd_gutenberg_2','2','Second',subtitle,contributors_text,series_text,publisher_text,isbn13,categories_text,keywords_text,description,availability,0,currency,price_minor,average_rating,review_count,first_ingested_at,updated_at,product_created_at,product_updated_at,fore_bestseller_score,fore_trending_score,fore_read_score,fore_wishlist_score,fore_rating_score,fore_noteworthy_score FROM catalog_search_documents WHERE product_id='prd_gutenberg_1';
      INSERT INTO catalog_search_documents SELECT 'prd_gutenberg_3','3','Suppressed',subtitle,contributors_text,series_text,publisher_text,isbn13,categories_text,keywords_text,description,availability,1,currency,price_minor,average_rating,review_count,first_ingested_at,updated_at,product_created_at,product_updated_at,fore_bestseller_score,fore_trending_score,fore_read_score,fore_wishlist_score,fore_rating_score,fore_noteworthy_score FROM catalog_search_documents WHERE product_id='prd_gutenberg_1';
    `);
  });
  const lookup=l=>t.prepare("SELECT categories,source_revision FROM cove_query_language_categories WHERE language=?").get(l);
  const expected=l=>t.prepare("SELECT c.name value,count(DISTINCT d.product_id) count FROM catalog_search_documents d JOIN products p ON p.id=d.product_id JOIN editions e ON e.id=p.edition_id JOIN edition_categories ec ON ec.edition_id=e.id JOIN categories c ON c.id=ec.category_id WHERE d.suppressed=0 AND d.availability='available' AND p.storefront_status='active' AND p.source_name='gutenberg' AND p.format='ebook' AND e.release_status='available' AND p.id>='prd_gutenberg_0' AND p.id<'prd_gutenberg_:' AND EXISTS(SELECT 1 FROM edition_languages el WHERE el.edition_id=e.id AND lower(el.language_code)=?) GROUP BY c.name ORDER BY count DESC,value LIMIT 40").all(l).map(r=>({...r}));
  for(const lang of ["en","fr"])assert.deepEqual(JSON.parse(lookup(lang).categories),expected(lang));
  assert.deepEqual(JSON.parse(lookup("en").categories),[{value:"Fiction",count:2},{value:"Other",count:1}]);
  s.exec("UPDATE catalog_search_documents SET suppressed=1 WHERE product_id='prd_gutenberg_2'");
  const delta=await refreshCatalogQueryTick(a,b);
  assert.equal(delta.state,"delta-published");assert.equal(lookup("en").source_revision,delta.revision);
  for(const lang of ["en","fr"])assert.deepEqual(JSON.parse(lookup(lang).categories),expected(lang));
  s.exec("DELETE FROM edition_languages WHERE edition_id='ed_gutenberg_1' AND language_code='fr'");
  await finish(a,b);
  assert.equal(lookup("fr"),undefined);
  assert.deepEqual(JSON.parse(lookup("en").categories),expected("en"));
  s.close();t.close();
});

test("language cutover verifies a sealed revision, reconciles lost acknowledgement and refuses drift", async () => {
  const { activateLanguageSummary } = await import("./staging/catalog-language-cutover.mjs");
  const { s, t } = fixture();
  t.exec(file("0008_target_filter_indexes.sql"));
  for (const name of ["publish","seal_insert","seal_update","seal_delete"])
    t.exec("DROP TRIGGER cove_query_language_categories_" + name);
  t.exec("DROP VIEW cove_query_language_category_build; DROP TABLE cove_query_language_categories");
  let applied = 0;
  const options = {
    expectedProducts: 1,
    query: async (id, sql) => (id === "4bd657ac-8789-403e-a28c-93aba8d0a989" ? s : t).prepare(sql).all(),
    apply: async (id, sql) => {
      assert.equal(id, "bbcc3141-9d92-4799-b30d-9b99d6e5529d");
      applied++;
      t.exec(sql);
      throw Error("lost acknowledgement");
    },
  };
  const receipt = await activateLanguageSummary(options);
  assert.equal(receipt.languages, 1);
  assert.deepEqual(await activateLanguageSummary(options), receipt);
  assert.equal(applied, 1);
  t.exec("DROP TRIGGER cove_query_language_categories_seal_update");
  await assert.rejects(activateLanguageSummary(options), /Partial migration/);
  s.exec("UPDATE catalog_search_documents SET title='Changed'");
  await assert.rejects(activateLanguageSummary(options), /Primary revision changed/);
  assert.equal(applied, 1);
});
