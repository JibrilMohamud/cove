/* eslint-disable prettier/prettier -- closed SQL projection and atomic refresh checkpoints */
import {queryTables,candidatePageSql,QUERY_CANDIDATE_DB} from "./catalog-query-candidate.mjs";

export const REFRESH_DB_ID=QUERY_CANDIDATE_DB;
export const SUMMARY_SELECT="WITH candidate AS MATERIALIZED (SELECT d.product_id,e.id edition_id,p.format,pub.name publisher,d.availability,d.price_minor,d.currency FROM catalog_search_documents d CROSS JOIN products p ON p.id=d.product_id CROSS JOIN editions e ON e.id=p.edition_id LEFT JOIN publishers pub ON pub.id=e.publisher_id WHERE p.storefront_status='active' AND p.source_name<>'upload' AND d.suppressed=0 AND e.release_status IN ('available','preorder') AND d.availability='available' AND p.source_name='gutenberg' AND p.format='ebook' AND e.release_status='available' AND p.id>='prd_gutenberg_0' AND p.id<'prd_gutenberg_:') SELECT (SELECT COUNT(*) FROM candidate) total,(SELECT json_group_array(json_object('value',value,'count',count)) FROM (SELECT c.name value,count(DISTINCT x.product_id) count FROM candidate x JOIN edition_categories ec ON ec.edition_id=x.edition_id JOIN categories c ON c.id=ec.category_id GROUP BY c.name ORDER BY count DESC,value LIMIT 40)) categories,(SELECT json_group_array(json_object('value',value,'count',count)) FROM (SELECT el.language_code value,count(DISTINCT x.product_id) count FROM candidate x JOIN edition_languages el ON el.edition_id=x.edition_id AND el.kind='content' GROUP BY el.language_code ORDER BY count DESC,value LIMIT 30)) languages,(SELECT json_group_array(json_object('value',value,'count',count)) FROM (SELECT publisher value,count(*) count FROM candidate WHERE publisher<>'' GROUP BY publisher ORDER BY count DESC,value LIMIT 30)) publishers,(SELECT json_group_array(json_object('value',value,'count',count)) FROM (SELECT s.name value,count(DISTINCT x.product_id) count FROM candidate x JOIN series_memberships sm ON sm.edition_id=x.edition_id JOIN series s ON s.id=sm.series_id GROUP BY s.name ORDER BY count DESC,value LIMIT 30)) series,(SELECT json_group_array(json_object('value',value,'count',count)) FROM (SELECT format value,count(*) count FROM candidate GROUP BY format ORDER BY count DESC,value LIMIT 20)) formats,(SELECT json_group_array(json_object('value',value,'count',count)) FROM (SELECT availability value,count(*) count FROM candidate GROUP BY availability ORDER BY count DESC,value LIMIT 10)) availability,(SELECT json_object('min',min(price_minor),'max',max(price_minor),'currency',max(currency)) FROM candidate HAVING count(*)>0) price";
const canonicalRevisionSql="SELECT epoch,revision FROM cove_query_revision WHERE singleton=1";
const controlSql="SELECT * FROM cove_query_refresh WHERE singleton=1";
const buildSql="SELECT state,source_epoch,source_revision FROM cove_query_build WHERE singleton=1";
const q=s=>'"'+s+'"';
const same=(a,b)=>a?.epoch===b?.epoch&&a?.revision===b?.revision;
const stamp=r=>({epoch:r.source_epoch,revision:r.source_revision});
const publicEdition="p.source_name='gutenberg' AND p.format='ebook'";
const linked=(table,alias,column,reference)=>"EXISTS(SELECT 1 FROM "+table+" "+alias+" CROSS JOIN products p ON p.edition_id="+alias+".edition_id WHERE "+alias+"."+column+"="+reference+" AND "+publicEdition+")"; // CROSS JOIN pins the join order (links, then products by edition): SQLite otherwise scanned every public product per row (24 s, ~3M rows for categories), overloading primary D1.
// The initial importer used a detached, redacted snapshot. The live source
// must not export unrelated publisher, category, series or taxonomy metadata.
const nodeScope=linked("edition_taxonomy_nodes","et","taxonomy_node_id","storefront_taxonomy_nodes.id");
const liveScope={
  publishers:"publishers.id IN (SELECT e.publisher_id FROM products p CROSS JOIN editions e ON e.id=p.edition_id WHERE "+publicEdition+")", // editions has no publisher index: collect the public publishers once.
  categories:linked("edition_categories","ec","category_id","categories.id"),
  series:linked("series_memberships","sm","series_id","series.id"),
  storefront_taxonomies:"EXISTS(SELECT 1 FROM storefront_taxonomy_nodes tn CROSS JOIN edition_taxonomy_nodes et ON et.taxonomy_node_id=tn.id CROSS JOIN products p ON p.edition_id=et.edition_id WHERE tn.taxonomy_id=storefront_taxonomies.id AND "+publicEdition+")",
  storefront_taxonomy_nodes:nodeScope,
  storefront_taxonomy_node_localizations:linked("edition_taxonomy_nodes","et","taxonomy_node_id","storefront_taxonomy_node_localizations.taxonomy_node_id"),
};
const tables=["catalog_search_fts",...queryTables.map(s=>s.table)];
function livePageSql(spec,cursor){
  const sql=candidatePageSql(spec,cursor);
  return liveScope[spec.table] ? sql.replace(" WHERE "+spec.where," WHERE "+liveScope[spec.table]) : sql;
}
async function read(db,sql,args=[],primary=false){
  const handle=primary?db.withSession("first-primary"):db;
  const x=await handle.prepare(sql).bind(...args).all();
  if(x?.success!==true||!Array.isArray(x.results)||(x.meta?.changes??0)!==0||(x.meta?.rows_written??0)!==0||(primary&&x.meta?.served_by_primary!==true))
    throw Error("catalog_refresh_read_receipt");
  return x.results;
}
async function revision(source){
  const rows=await read(source,canonicalRevisionSql,[],true);
  const r=rows[0];
  if(rows.length!==1||!/^[a-f0-9]{32}$/.test(r?.epoch)||!Number.isSafeInteger(r.revision)||r.revision<0)
    throw Error("catalog_refresh_bad_revision");
  return r;
}
const one=async(db,sql)=>{const rows=await read(db,sql);if(rows.length!==1)throw Error("catalog_refresh_control_missing");return rows[0];};
function projected(spec,rows){
  if(rows.length>spec.limit)throw Error("catalog_refresh_page_overflow");
  if(spec.table==="products"&&rows.some(r=>r.source_name!=="gutenberg"||r.format!=="ebook"||!/^prd_gutenberg_[A-Za-z0-9_]+$/.test(r.id)))throw Error("catalog_refresh_public_scope");
  if(spec.table==="catalog_search_documents"&&rows.some(r=>!/^prd_gutenberg_[A-Za-z0-9_]+$/.test(r.product_id)))throw Error("catalog_refresh_public_scope");
  const values=rows.map(r=>spec.columns.map(c=>r[c]));
  if(values.some(row=>row.some(v=>v===undefined||typeof v==="object"&&v!==null)))throw Error("catalog_refresh_bad_projection");
  return values;
}
function insertStatements(db,spec,values){
  const sql="INSERT INTO "+q(spec.table)+"("+spec.columns.map(q).join(",")+") SELECT "+spec.columns.map((_,i)=>"json_extract(value,'$["+i+"]')").join(",")+" FROM json_each(?)";
  const encoder=new TextEncoder(),out=[];
  let chunk=[],size=2;
  const flush=()=>{if(chunk.length)out.push(db.prepare(sql).bind("["+chunk.join(",")+"]"));chunk=[];size=2;};
  for(const value of values){
    const row=JSON.stringify(value),bytes=encoder.encode(row).length;
    if(bytes+2>60000)throw Error("catalog_refresh_row_too_large");
    if(size+bytes+(chunk.length?1:0)>60000)flush();
    size+=bytes+(chunk.length?1:0);chunk.push(row);
  }
  flush();return out;
}
// Small, identity-preserving document updates have a complete contiguous
// journal. Every other mutation (including REPLACE and key changes) leaves
// a gap and uses the existing verified full rebuild. Never infer coverage.
export const MAX_DELTA_REVISIONS=64;
export const MAX_DELTA_DOCUMENTS=32;
async function documentDelta(source,target,build,live,clock){
  const from=build.source_revision,to=live.revision;
  if(build.source_epoch!==live.epoch||!Number.isSafeInteger(from)||from<0||to<=from||to-from>MAX_DELTA_REVISIONS)return null;
  const journal=await read(source,"SELECT revision,product_id FROM cove_query_document_delta WHERE revision>? AND revision<=? ORDER BY revision",[from,to],true);
  if(journal.length!==to-from||journal.some((r,i)=>r.revision!==from+i+1||typeof r.product_id!=="string"||!r.product_id))return null;
  const ids=[...new Set(journal.map(r=>r.product_id))].sort();
  if(ids.length>MAX_DELTA_DOCUMENTS)return null;
  const spec=queryTables.find(s=>s.table==="catalog_search_documents");
  const filter="product_id IN (SELECT value FROM json_each(?))";
  const cols=spec.columns.map(q).join(",");
  const key=JSON.stringify(ids);
  const current=await read(source,"SELECT "+cols+" FROM catalog_search_documents WHERE "+spec.where+" AND "+filter+" ORDER BY product_id",[key],true);
  const before=await read(target,"SELECT product_id,external_book_id FROM catalog_search_documents WHERE "+filter+" ORDER BY product_id",[key]);
  // Nonpublic changes may be omitted from both sides. A membership or
  // identifier change requires a full rebuild, not a best-effort delta.
  if(JSON.stringify(before.map(r=>[r.product_id,r.external_book_id]))!==JSON.stringify(current.map(r=>[r.product_id,r.external_book_id])))return null;
  if(!same(await revision(source),live))return {changed:true};
  const values=projected(spec,current);
  const publicIds=JSON.stringify(current.map(r=>r.product_id));
  const expected=JSON.stringify(values);
  if(new TextEncoder().encode(expected).length>60000)return null;
  // FTS does not index product_id. Scan it once per bounded batch, then
  // let the original document INSERT trigger rebuild only changed rows.
  const writes=[
    target.prepare("UPDATE cove_query_build SET state='building',verified_at=NULL WHERE singleton=1 AND state='verified'"),
    target.prepare("DELETE FROM catalog_search_fts WHERE product_id IN (SELECT value FROM json_each(?))").bind(publicIds),
    target.prepare("DELETE FROM catalog_search_documents WHERE "+filter).bind(publicIds),
    ...insertStatements(target,spec,values),
    target.prepare("INSERT INTO cove_query_delta_guard(product_ids,expected_rows) VALUES(?,?)").bind(publicIds,expected),
    target.prepare("DELETE FROM cove_query_summary"),
    target.prepare("INSERT INTO cove_query_summary "+SUMMARY_SELECT),
    target.prepare("UPDATE cove_query_build SET state='verified',source_epoch=?,source_revision=?,verified_at=? WHERE singleton=1 AND state='building'").bind(live.epoch,live.revision,clock()),
  ];
  return {writes,documents:current.length,revisions:journal.length};
}
/** One owner cron invocation. No new primary writer or remote SQL endpoint.
 * At most two pages per tick in production; a changing source restarts the
 * bounded rebuild, never certifies an inconsistent corpus. While building,
 * existing customer code performs its canonical fail-closed fallback. */
export async function refreshCatalogQueryTick(source,target,{maxPages=2,maxWallMs=20000,clock=Date.now}={}){
  if(!source||!target||source===target||typeof source.withSession!=="function"||!Number.isInteger(maxPages)||maxPages<1||maxPages>80||maxWallMs<1||maxWallMs>90000)
    throw Error("catalog_refresh_invalid");
  const started=clock(),token=crypto.randomUUID();
  const lease=await target.prepare("UPDATE cove_query_refresh SET lease_token=?,lease_until=? WHERE singleton=1 AND lease_until<=?").bind(token,started+120000,started).run();
  if(lease?.success!==true)throw Error("catalog_refresh_lease_failed");
  if(lease.meta?.changes!==1)return {state:"busy",pages:0};
  let pages=0;
  try{
    let r=await one(target,controlSql);
    const b=await one(target,buildSql);
    const sourceStamp=await revision(source);
    const advance=async(phase,table_idx,cursor,extra=[],newStamp=stamp(r))=>{
      const cursor_json=JSON.stringify(cursor);
      const receipts=await target.batch([
        target.prepare("INSERT INTO cove_query_refresh_guard VALUES(?,?,?,?,?)").bind(token,r.phase,r.table_idx,r.cursor_json,clock()),
        ...extra,
        target.prepare("UPDATE cove_query_refresh SET phase=?,table_idx=?,cursor_json=?,source_epoch=?,source_revision=? WHERE singleton=1 AND lease_token=?").bind(phase,table_idx,cursor_json,newStamp.epoch,newStamp.revision,token),
      ]);
      if(receipts.some(x=>x?.success!==true)||receipts.at(-1)?.meta?.changes!==1)throw Error("catalog_refresh_checkpoint_failed");
      r={...r,phase,table_idx,cursor_json,source_epoch:newStamp.epoch,source_revision:newStamp.revision};
    };
    if(r.phase==="idle"&&b.state==="verified"&&same(stamp(b),sourceStamp))return {state:"current",pages,revision:sourceStamp.revision};
    if(r.phase==="idle"&&b.state!=="verified")throw Error("catalog_refresh_initial_build_not_verified");
    if(r.phase==="idle"&&b.state==="verified"){
      const delta=await documentDelta(source,target,b,sourceStamp,clock);
      if(delta?.changed)return {state:"source-changed",pages};
      if(delta){
        await advance("idle",0,null,delta.writes,sourceStamp);
        return {state:"delta-published",pages:1,revision:sourceStamp.revision,documents:delta.documents,revisions:delta.revisions};
      }
    }
    if(r.phase!=="idle"&&b.state!=="building")throw Error("catalog_refresh_build_state");
    if(r.phase==="idle"||!same(stamp(r),sourceStamp)){
      await advance("clear",0,null,[
        target.prepare("UPDATE cove_query_build SET state='building',source_epoch=NULL,source_revision=NULL,verified_at=NULL WHERE singleton=1"),
      ],sourceStamp);
    }
    while(pages<maxPages&&clock()-started<maxWallMs){
      if(r.phase==="clear"){
        const table=tables[r.table_idx];
        if(!table)throw Error("catalog_refresh_clear_index");
        const rows=await read(target,"SELECT rowid AS rid FROM "+q(table)+" ORDER BY rowid LIMIT 2000");
        if(rows.length){
          await advance("clear",r.table_idx,null,[target.prepare("DELETE FROM "+q(table)+" WHERE rowid IN (SELECT rowid FROM "+q(table)+" ORDER BY rowid LIMIT 2000)")]);
        }else if(r.table_idx+1===tables.length){
          await advance("copy",0,null);
        }else await advance("clear",r.table_idx+1,null);
      }else if(r.phase==="copy"||r.phase==="verify"){
        const spec=queryTables[r.table_idx];
        if(!spec)throw Error("catalog_refresh_table_index");
        const cursor=JSON.parse(r.cursor_json);
        const rows=await read(source,livePageSql(spec,cursor),cursor||[],true);
        const values=projected(spec,rows);
        const last=rows.length?spec.keys.map(k=>rows.at(-1)[k]):cursor;
        if(rows.length&&JSON.stringify(last)===JSON.stringify(cursor))throw Error("catalog_refresh_cursor_stalled");
        if(r.phase==="verify"){
          const actual=await read(target,candidatePageSql(spec,cursor,true),cursor||[]);
          if(JSON.stringify(projected(spec,actual))!==JSON.stringify(values))throw Error("catalog_refresh_exact_mismatch");
        }
        if(!same(await revision(source),stamp(r)))return {state:"source-changed",pages};
        const writes=r.phase==="copy"?insertStatements(target,spec,values):[];
        if(rows.length===spec.limit)await advance(r.phase,r.table_idx,last,writes);
        else if(r.table_idx+1<queryTables.length)await advance(r.phase,r.table_idx+1,null,writes);
        else await advance(r.phase==="copy"?"verify":"publish",0,null,writes);
      }else if(r.phase==="publish"){
        const counts=await one(target,"SELECT (SELECT COUNT(*) FROM catalog_search_documents WHERE suppressed=0) AS documents,(SELECT COUNT(*) FROM catalog_search_fts) AS indexed_count");
        if(counts.documents!==counts.indexed_count)throw Error("catalog_refresh_fts_count_mismatch");
        const fts=await one(target,"SELECT COUNT(DISTINCT f.product_id) AS unique_count,COALESCE(SUM(CASE WHEN d.product_id IS NULL OR d.suppressed<>0 OR "+["external_book_id","title","subtitle","contributors_text","series_text","publisher_text","isbn13","categories_text","keywords_text","description"].map(c=>"f."+c+" IS NOT d."+c).join(" OR ")+" THEN 1 ELSE 0 END),0) AS mismatches FROM catalog_search_fts f LEFT JOIN catalog_search_documents d ON d.product_id=f.product_id");
        if(fts.unique_count!==counts.documents||fts.mismatches!==0)throw Error("catalog_refresh_fts_content_mismatch");
        if(!same(await revision(source),stamp(r)))return {state:"source-changed",pages};
        // The source may change just after this receipt; the existing
        // customer read fence still checks current primary revision after
        // reading the result. Never reuse a stale generation as authority.
        await advance("idle",0,null,[
          target.prepare("DELETE FROM cove_query_summary"),
          target.prepare("INSERT INTO cove_query_summary "+SUMMARY_SELECT),
          target.prepare("UPDATE cove_query_build SET state='verified',source_epoch=?,source_revision=?,verified_at=? WHERE singleton=1 AND state='building'").bind(r.source_epoch,r.source_revision,clock()),
        ]);
        return {state:"published",pages,revision:sourceStamp.revision};
      }else throw Error("catalog_refresh_phase");
      pages++;
    }
    return {state:r.phase,pages,revision:r.source_revision};
  }finally{
    const release=await target.prepare("UPDATE cove_query_refresh SET lease_token=NULL,lease_until=0 WHERE singleton=1 AND lease_token=?").bind(token).run();
    if(release?.success!==true)throw Error("catalog_refresh_lease_release_failed");
  }
}
