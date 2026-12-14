/* eslint-disable prettier/prettier -- exact production SQL extracted from the consuming modules */
import assert from "node:assert/strict";
import {test} from "node:test";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
test("social work identifier lookup is index-driven for IDs, public IDs and aliases",()=>{
 const source=readFileSync("src/features/fore/social.server.ts","utf8");
 const query=source.match(/SELECT w\.\* FROM works w WHERE w\.id=\(SELECT id FROM \(SELECT id,0 priority[^\x60]+/)[0];
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("CREATE TABLE works(id TEXT PRIMARY KEY,public_id TEXT,title TEXT); CREATE UNIQUE INDEX idx_works_public_id ON works(public_id) WHERE public_id IS NOT NULL; CREATE TABLE catalog_public_aliases(entity_type TEXT,alias TEXT,entity_id TEXT,PRIMARY KEY(entity_type,alias)); CREATE INDEX idx_catalog_public_alias_entity ON catalog_public_aliases(entity_type,entity_id); INSERT INTO works VALUES('internal','public','Title'),('other','other-public','Other'); INSERT INTO catalog_public_aliases VALUES('work','legacy','internal'),('edition','wrong','internal'),('work','orphan','missing'),('work','public','other');");
  const lookup=ref=>db.prepare(query).get(ref,ref,ref)?.id;
  for(const ref of ["internal","public","legacy"])assert.equal(lookup(ref),"internal");
  for(const ref of ["wrong","orphan","missing"])assert.equal(lookup(ref),undefined);
  const plan=db.prepare("EXPLAIN QUERY PLAN "+query).all("legacy","legacy","legacy").map(x=>x.detail);
  assert.ok(plan.some(x=>x.includes("idx_works_public_id")));
  assert.ok(plan.some(x=>x.includes("sqlite_autoindex_catalog_public_aliases_1")));
  assert.ok(!plan.some(x=>/^SCAN (w|works|catalog_public_aliases)$/.test(x)));
 }finally{db.close();}
});
test("territory alias and sellability resolve in one live query without altering deny semantics",()=>{
 const source=readFileSync("src/features/fore/rights.server.ts","utf8");
 const query=source.match(/SELECT r\.code,t\.is_sellable FROM \(SELECT COALESCE[^"]+/)[0];
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("CREATE TABLE territories(code TEXT PRIMARY KEY,is_sellable INTEGER); CREATE TABLE territory_aliases(alias_code TEXT PRIMARY KEY,territory_code TEXT); INSERT INTO territories VALUES('US',1),('GB',1),('ZZ',0); INSERT INTO territory_aliases VALUES('UK','GB'),('XX','ZZ'),('YY','NO'),('AA','');");
  for(const [input,code,sellable] of [["US","US",1],["UK","GB",1],["XX","ZZ",0],["YY","NO",null],["AA","AA",null],["QQ","QQ",null]]){
   const row=db.prepare(query).get(input,input);
   assert.equal(row.code,code);assert.equal(row.is_sellable,sellable);
  }
 }finally{db.close();}
});

test("discovery combined lookup preserves existing work redirects, alias and missing behavior",()=>{
 const source=readFileSync("src/features/fore/discovery.server.ts","utf8");
 const query=source.match(/SELECT w\.\* FROM \(SELECT COALESCE\(\(SELECT id FROM \(\s*SELECT id FROM works[^\x60]+/)[0];
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("CREATE TABLE works(id TEXT PRIMARY KEY,public_id TEXT,canonical_status TEXT); CREATE TABLE catalog_public_aliases(entity_type TEXT,alias TEXT,entity_id TEXT); CREATE TABLE external_identifiers(entity_type TEXT,value TEXT,entity_id TEXT); CREATE TABLE work_redirects(old_work_id TEXT PRIMARY KEY,canonical_work_id TEXT); INSERT INTO works VALUES('w1','pub1','canonical'),('w2','pub2','redirected'),('w3','pub3','redirected'); INSERT INTO work_redirects VALUES('w2','w1'); INSERT INTO catalog_public_aliases VALUES('work','legacy','w2'),('edition','wrong','w1'); INSERT INTO external_identifiers VALUES('work','external','w1');");
  const legacy=ref=>{
    const hit=db.prepare("SELECT id FROM works WHERE public_id=? OR id=? UNION SELECT entity_id id FROM catalog_public_aliases WHERE entity_type='work' AND alias=? UNION SELECT entity_id id FROM external_identifiers WHERE entity_type='work' AND value=? LIMIT 1").get(ref,ref,ref,ref);
    let id=hit?String(hit.id):ref;
    const redirect=db.prepare("SELECT canonical_work_id FROM work_redirects WHERE old_work_id=?").get(id);
    if(redirect?.canonical_work_id)id=String(redirect.canonical_work_id);
    return db.prepare("SELECT * FROM works WHERE id=? AND canonical_status<>'redirected'").get(id);
  };
  for(const ref of ["w1","pub1","w2","pub2","legacy","external","wrong","w3","missing"])assert.deepEqual(db.prepare(query).get(ref,ref,ref,ref,ref),legacy(ref));
 }finally{db.close();}
});
test("entity identity prioritizes direct ID, typed alias and legacy slug in one read",()=>{
 const source=readFileSync("src/features/fore/discovery.server.ts","utf8");
 const query=source.match(/SELECT COALESCE\(\(SELECT id FROM \$\{table\}[^\x60]+/)[0].replaceAll("${table}","contributors");
 const db=new DatabaseSync(":memory:");
 try{
  db.exec("CREATE TABLE contributors(id TEXT PRIMARY KEY,slug TEXT); CREATE TABLE catalog_entity_slugs(entity_type TEXT,slug TEXT,entity_id TEXT); INSERT INTO contributors VALUES('direct','first'),('alias-target','legacy'),('other','other'); INSERT INTO catalog_entity_slugs VALUES('author','direct','other'),('author','alias','alias-target'),('publisher','wrong','other');");
  for(const [ref,expected] of [["direct","direct"],["ALIAS","alias-target"],["LEGACY","alias-target"],["wrong",null],["missing",null]])assert.equal(db.prepare(query).get(ref,"author",ref.toLowerCase(),ref).id,expected);
 }finally{db.close();}
});
