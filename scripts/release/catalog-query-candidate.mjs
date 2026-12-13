/* eslint-disable prettier/prettier -- Static public projection; keep the SQL column allowlist auditable. */
export const QUERY_SOURCE_SNAPSHOT = "15ce2ea3-17f8-4d99-9015-a78a6a3af05d";
export const QUERY_CANDIDATE_DB = "bbcc3141-9d92-4799-b30d-9b99d6e5529d";
const pub = "p.source_name='gutenberg' AND p.format='ebook'";
const edition = (column) => "EXISTS(SELECT 1 FROM products p WHERE p.edition_id="+column+" AND "+pub+")";
const item = (table,keys,cols,where="1=1",limit=2000,expressions={}) =>
  Object.freeze({table,keys:keys.split(" "),columns:cols.split(" "),where,limit,expressions});
// This is a projection from a detached, already redacted snapshot. It is
// deliberately smaller than the old staging copy, and never copies an
// asset object key, access grant, entitlement, account, review or event.
export const queryTables = Object.freeze([
  item("products","id","id edition_id format storefront_status source_name source_external_id public_id","source_name='gutenberg' AND format='ebook'"),
  item("editions","id","id public_id title language release_status publisher_id imprint_id publication_date release_date preorder_date",edition("editions.id")),
  item("publishers","id","id name"),
  item("contributors","id","id name","EXISTS(SELECT 1 FROM edition_contributors ec INDEXED BY idx_edition_contributors_person CROSS JOIN products p INDEXED BY idx_products_edition ON p.edition_id=ec.edition_id WHERE ec.contributor_id=contributors.id AND "+pub+")"),
  item("categories","id","id name"),
  item("series","id","id name"),
  item("edition_contributors","edition_id contributor_id role","edition_id contributor_id role position",edition("edition_contributors.edition_id"),2800),
  item("edition_categories","edition_id category_id","edition_id category_id position",edition("edition_categories.edition_id"),2800),
  item("edition_languages","edition_id language_code kind","edition_id language_code kind",edition("edition_languages.edition_id"),2800),
  item("series_memberships","series_id edition_id","series_id edition_id",edition("series_memberships.edition_id"),2800),
  item("storefront_taxonomies","id","id name version is_default status"),
  item("storefront_taxonomy_nodes","id","id taxonomy_id parent_id slug path name description depth sort_order visible featured seo_title seo_description"),
  item("storefront_taxonomy_node_localizations","taxonomy_node_id locale","taxonomy_node_id locale name description seo_title seo_description"),
  item("edition_taxonomy_nodes","edition_id taxonomy_node_id","edition_id taxonomy_node_id",edition("edition_taxonomy_nodes.edition_id"),2800),
  item("digital_assets","id","id edition_id kind current_version_id","kind='cover' AND "+edition("digital_assets.edition_id")),
  item("asset_versions","id","id source_url","EXISTS(SELECT 1 FROM digital_assets da JOIN products p ON p.edition_id=da.edition_id WHERE da.id=asset_versions.asset_id AND da.current_version_id=asset_versions.id AND da.kind='cover' AND "+pub+")",2000,{
    source_url:"CASE WHEN EXISTS(SELECT 1 FROM digital_assets da JOIN products p ON p.edition_id=da.edition_id WHERE da.id=asset_versions.asset_id AND da.current_version_id=asset_versions.id AND da.kind='cover' AND "+pub+" AND p.source_external_id NOT GLOB '*[^0-9]*' AND p.source_external_id<>'' AND da.edition_id='ed_gutenberg_'||p.source_external_id AND asset_versions.source_url IN ('https://www.gutenberg.org/cache/epub/'||p.source_external_id||'/pg'||p.source_external_id||'.cover.small.jpg','https://www.gutenberg.org/cache/epub/'||p.source_external_id||'/pg'||p.source_external_id||'.cover.medium.jpg','https://www.gutenberg.org/cache/epub/'||p.source_external_id||'/pg'||p.source_external_id||'.cover.large.jpg')) THEN source_url ELSE NULL END"
  }),
  item("catalog_search_documents","product_id","product_id external_book_id title subtitle contributors_text series_text publisher_text isbn13 categories_text keywords_text description availability suppressed currency price_minor average_rating review_count first_ingested_at updated_at product_created_at product_updated_at fore_bestseller_score fore_trending_score fore_read_score fore_wishlist_score fore_rating_score fore_noteworthy_score","EXISTS(SELECT 1 FROM products p WHERE p.id=catalog_search_documents.product_id AND "+pub+")",500),
]);
const q = (s)=>'"'+s+'"';
const read = async (db,sql,args=[])=>{
  const result=await db.prepare(sql).bind(...args).all();
  if(result?.success!==true||!Array.isArray(result.results)||(result.meta?.changes??0)!==0||(result.meta?.rows_written??0)!==0)
    throw Error("catalog_query_read_receipt_invalid");
  return result.results;
};
export function candidatePageSql(spec,cursor,target=false){
  if(!queryTables.includes(spec)||cursor!==null&&(!Array.isArray(cursor)||cursor.length!==spec.keys.length||cursor.some(v=>typeof v!=="string")))
    throw Error("catalog_query_bad_cursor");
  const cols=spec.columns.map(c=>target||!spec.expressions[c]?q(c):spec.expressions[c]+" AS "+q(c)).join(",");
  const seek=cursor===null?"":" AND ("+spec.keys.map(q).join(",")+")>("+spec.keys.map(()=>"?").join(",")+")";
  return "SELECT "+cols+" FROM "+q(spec.table)+" WHERE "+(target?"1=1":spec.where)+seek+" ORDER BY "+spec.keys.map(q).join(",")+" LIMIT "+spec.limit;
}
function insertSql(spec){
  return "INSERT INTO "+q(spec.table)+"("+spec.columns.map(q).join(",")+") SELECT "+spec.columns.map((_,i)=>"json_extract(value,'$["+i+"]')").join(",")+" FROM json_each(?)";
}
function chunks(rows){
  const result=[];let chunk=[],size=2;
  const encoder=new TextEncoder();
  for(const row of rows){
    const json=JSON.stringify(row),bytes=encoder.encode(json).length;
    if(bytes+2>60000)throw Error("catalog_query_row_too_large");
    if(size+bytes+(chunk.length?1:0)>60000){
      result.push("["+chunk.join(",")+"]");chunk=[];size=2;
    }
    size+=bytes+(chunk.length?1:0);chunk.push(json);
  }
  if(chunk.length)result.push("["+chunk.join(",")+"]");
  return result;
}
/** Resumable copy from the detached staging snapshot only. All candidate
 * writes and the cursor are committed together. No production primary port,
 * mutable SQL, public route or automatic serving promotion is provided. */
export async function copyCatalogQueryTick(source,target,{maxPages=12,maxWallMs=20000,clock=Date.now}={}){
  if(source===target||!Number.isInteger(maxPages)||maxPages<1||maxPages>80||maxWallMs<1||maxWallMs>90000)
    throw Error("catalog_query_copy_invalid");
  const start=clock(),token=crypto.randomUUID();
  const acquired=await target.prepare("UPDATE cove_query_build SET lease_token=?,lease_until=? WHERE singleton=1 AND state='building' AND source_snapshot=? AND lease_until<=?").bind(token,start+180000,QUERY_SOURCE_SNAPSHOT,start).run();
  if(acquired.meta?.changes!==1)return {state:(await read(target,"SELECT state FROM cove_query_build WHERE singleton=1"))[0]?.state||"missing",pages:0};
  let pages=0;
  try{
    for(const spec of queryTables){
      await target.prepare("INSERT OR IGNORE INTO cove_query_copy_progress(table_name) VALUES(?)").bind(spec.table).run();
      for(;;){
        if(pages>=maxPages||clock()-start>=maxWallMs)return {state:"building",pages};
        const progress=(await read(target,"SELECT cursor_json,rows_copied,complete FROM cove_query_copy_progress WHERE table_name=?",[spec.table]))[0];
        if(progress.complete===1)break;
        const cursor=JSON.parse(progress.cursor_json);
        const rows=await read(source,candidatePageSql(spec,cursor),cursor||[]);
        if(rows.length>spec.limit)throw Error("catalog_query_page_overflow");
        const values=rows.map(r=>spec.columns.map(c=>r[c]));
        if(values.some(row=>row.some(v=>v===undefined||typeof v==="object"&&v!==null)))throw Error("catalog_query_projection_invalid");
        const last=rows.length?spec.keys.map(k=>rows.at(-1)[k]):cursor;
        if(rows.length&&JSON.stringify(last)===JSON.stringify(cursor))throw Error("catalog_query_cursor_stalled");
        // Keep the source scope closed; the importer cannot ingest arbitrary
        // uploaded product rows or their FTS documents.
        if(spec.table==="products"&&rows.some(r=>r.source_name!=="gutenberg"||r.format!=="ebook"||!/^prd_gutenberg_[A-Za-z0-9_]+$/.test(r.id)))throw Error("catalog_query_public_scope_invalid");
        if(spec.table==="catalog_search_documents"&&rows.some(r=>!/^prd_gutenberg_[A-Za-z0-9_]+$/.test(r.product_id)))throw Error("catalog_query_public_scope_invalid");
        const complete=rows.length<spec.limit?1:0;
        const statements=chunks(values).map(body=>target.prepare(insertSql(spec)).bind(body));
        // Lease guard first: a stale invocation must not write into another
        // import. The trigger raises on a bad lease, including stale cursor.
        statements.unshift(target.prepare("INSERT INTO cove_query_copy_guard(token,table_name,cursor_json,at_ms) VALUES(?,?,?,?)").bind(token,spec.table,progress.cursor_json,clock()));
        statements.push(target.prepare("UPDATE cove_query_copy_progress SET cursor_json=?,rows_copied=rows_copied+?,complete=? WHERE table_name=? AND cursor_json=? AND complete=0").bind(JSON.stringify(last),rows.length,complete,spec.table,progress.cursor_json));
        const receipts=await target.batch(statements);
        if(receipts.some(x=>x.success!==true)||receipts.at(-1)?.meta?.changes!==1)throw Error("catalog_query_checkpoint_failed");
        pages++;
        if(complete)break;
      }
    }
    const finished=await target.prepare("UPDATE cove_query_build SET state='copied' WHERE singleton=1 AND state='building' AND lease_token=? AND (SELECT COUNT(*) FROM cove_query_copy_progress WHERE complete=1)=?").bind(token,queryTables.length).run();
    if(finished.meta?.changes!==1)throw Error("catalog_query_copy_not_complete");
    return {state:"copied",pages};
  }finally{
    await target.prepare("UPDATE cove_query_build SET lease_token=NULL,lease_until=0 WHERE singleton=1 AND lease_token=?").bind(token).run();
  }
}
export default {
  async fetch(){return new Response(null,{status:404});},
  async scheduled(_controller,env){
    if(env.SOURCE_SNAPSHOT_ID!==QUERY_SOURCE_SNAPSHOT||env.TARGET_ID!==QUERY_CANDIDATE_DB||!env.SNAPSHOT||!env.CANDIDATE)throw Error("catalog_query_import_binding_invalid");
    const result=await copyCatalogQueryTick(env.SNAPSHOT,env.CANDIDATE,{maxPages:60,maxWallMs:75000});
    console.info(JSON.stringify({event:"catalog_query_candidate_copy",...result}));
  }
};
