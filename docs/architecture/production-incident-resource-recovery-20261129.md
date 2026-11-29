# Production customer recovery: bounded D1 and regional support

Active production owner: bd24aff3-a04e-4910-9cdd-76c0b4fe2ab9 (SHA-256 7eb26126080aeab144259ecc72283e1b005ac28acb61ac4e3b3c4c11ea77e7e1). Immediate rollback: 15078372-8209-4dd9-bbed-dd2681e47987. Prior bounded regional recovery: 1a354c0f-042e-4ae7-b315-cb3d61fad7be. All versions inherited the same 53 binding identities; no changes to rights records, D1 ownership, legal vetoes, commerce enrollment, or schedules.

Provider traces observed 388,520 rows read for a multi-product rights check, 1,390,669 for taxonomy counts and 811,263 for a homepage candidate query. Primary-key-first join order reduced a 24-product test to 408 rows in 5.3044 ms; a three-product test after adding on-demand support read 51 rows in 1.9283 ms. Expensive taxonomy refresh is suppressed on the quarantine business facade; cached counts may remain available. Advisory candidate work is limited to 512 candidates, and the book lookup uses exact indexes. Original search filter parsing and sorting are reused for free-book browsing. AU support is scoped to approved Australian source evidence and canonical stored EPUBs for AU. The production source cache has 4,253 active approved AU records, not a verified count of deliverable products. CA has 1,504 quarantined/stale records; no reinstatement. On-demand delivery only uses the vetted numeric US EPUB URL, existing grant, existing deny checks, and byte validation. Recently-added sample remains denied by owner checks; no successful uncached delivery or authenticated acquisition has been demonstrated.

Live HTTP 200 verified for popular browsing, search, A–Z, added, detail, stored EPUB and account/taxonomy (at the applicable deployments); latest Frankenstein detail and stored EPUB and search also passed. Australian SQL path sampled successfully (16 rows read); no Australian browser test. No claim of exhaustive reliability, full filter/facet parity, or release certification.

## Exact deployed module excerpts

### helpers

```js
const recoveryFreePath = "/production/existing-free-authorizations";
const recoveryFilePath = "/production/existing-free-epub";
const recoveryGrantPath = "/catalog/private-grant-free-library";
const recoveryFreeSql = "SELECT p.id productId,p.public_id publicId,p.source_external_id sourceId,e.id editionId,av.object_key objectKey,av.sha256 assetHash,da.downloadable downloadable,g.id grantId,sm.default_currency currency,av.version_number versionNumber,av.source_url sourceUrl\nFROM products p INDEXED BY sqlite_autoindex_products_1 CROSS JOIN editions e ON e.id=p.edition_id CROSS JOIN gutenberg_source_cache c ON c.id=p.source_external_id\nCROSS JOIN rights_grants g ON g.edition_id=e.id JOIN rights_grant_territories gt ON gt.grant_id=g.id\nCROSS JOIN gutenberg_rights_evidence ge ON ge.id=g.source_evidence_id AND ge.cache_id=c.id AND ge.source_id=c.source_id AND ge.source_item_id=c.source_item_id\nCROSS JOIN digital_assets da ON da.edition_id=e.id AND da.kind='epub' JOIN asset_versions av ON av.id=da.current_version_id AND av.asset_id=da.id\nCROSS JOIN storefront_markets sm ON sm.country_code=gt.territory_code\nWHERE p.id IN (__IDS__) AND p.source_name='gutenberg' AND p.id='prd_gutenberg_'||c.id AND e.id='ed_gutenberg_'||c.id AND p.format='ebook' AND p.storefront_status='active' AND e.release_status='available'\nAND c.rights_status='public-domain' AND c.commercial_use_status='approved' AND c.ingest_status='active' AND c.copyright=0 AND ((c.source_id='pg_us' AND gt.territory_code='US') OR (c.source_id='pg_au' AND gt.territory_code='AU' AND c.canonicalization_version='regional-gutenberg-v2'))\nAND c.rights_evidence_id=ge.id AND ge.status='approved' AND ge.determination='public-domain' AND ge.territory_code=gt.territory_code AND EXISTS(SELECT 1 FROM json_each(c.rights_territories_json) jt WHERE upper(jt.value)=gt.territory_code)\nAND gt.territory_code=? AND sm.market_status='active' AND g.status='active' AND g.decision='allow' AND g.license_type='public-domain' AND g.source='gutenberg-'||c.source_id||'-public-domain' AND g.format='ebook' AND g.sales_channel='retail' AND g.contract_id IS NULL AND g.contract_version_id IS NULL AND g.drm_requirement='none' AND (g.starts_at IS NULL OR g.starts_at<=?) AND (g.ends_at IS NULL OR g.ends_at>?)\nAND NOT EXISTS(SELECT 1 FROM rights_grants other CROSS JOIN rights_grant_territories ot ON ot.grant_id=other.id WHERE other.edition_id=e.id AND other.format='ebook' AND other.sales_channel='retail' AND ot.territory_code=gt.territory_code AND other.status='active' AND (other.starts_at IS NULL OR other.starts_at<=?) AND (other.ends_at IS NULL OR other.ends_at>?) AND (other.decision='deny' OR other.contract_id IS NOT NULL OR other.license_type<>'public-domain'))\nAND EXISTS(SELECT 1 FROM offers o WHERE o.product_id=p.id AND o.active=1 AND o.sales_channel='retail' AND o.offer_type='public-domain' AND o.amount_minor=0 AND (o.starts_at IS NULL OR o.starts_at<=?) AND (o.ends_at IS NULL OR o.ends_at>?))\nAND NOT EXISTS(SELECT 1 FROM offers o WHERE o.product_id=p.id AND o.active=1 AND o.sales_channel='retail' AND o.amount_minor<>0 AND (o.starts_at IS NULL OR o.starts_at<=?) AND (o.ends_at IS NULL OR o.ends_at>?))\nAND ((av.object_key IS NOT NULL AND length(av.sha256)=64) OR (c.source_id='pg_us' AND gt.territory_code='US' AND av.object_key IS NULL AND av.sha256 IS NULL AND av.source_url='https://www.gutenberg.org/ebooks/'||c.id||'.epub3.images')) AND da.drm_status='none' AND e.drm_status='none'";
function recoveryTerritory(request) {
  const territory = (request.headers.get("x-cove-client-country") || "").toUpperCase();
  return /^[A-Z]{2}$/.test(territory) && !["ZZ","XX","T1"].includes(territory) ? territory : null;
}
function recoveryJson(body,status=200) {
  return Response.json(body,{status,headers:{"cache-control":"private, no-store","x-content-type-options":"nosniff"}});
}
async function recoveryFreeRows(env,sql,input) {
  if (!input || !/^[A-Z]{2}$/.test(input.territory||"") || !Array.isArray(input.ids) || input.ids.length>60 || input.ids.some(id=>typeof id!=="string"||!/^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(id))) throw Error("free_scope_invalid");
  const ids=[...new Set(input.ids)];
  if(!ids.length||marketIsWithdrawn(sql,input.territory))return [];
  const clock=baselineClock(sql);
  const at=new Date().toISOString();
  const result=await env.PRIMARY_DB.prepare(recoveryFreeSql.replace("__IDS__",ids.map(()=>"?").join(","))).bind(...ids,input.territory,at,at,at,at,at,at,at,at).all();
  const now=baselineClock(sql);
  if(now.ownerEpoch!==clock.ownerEpoch||now.withdrawalSequence!==clock.withdrawalSequence||marketIsWithdrawn(sql,input.territory))return [];
  const allowed=[];
  for(const row of result.results){
    const stored=/^[a-f0-9]{64}$/.test(row.assetHash||"")&&row.objectKey==="epubs/"+row.sourceId+".epub";
    const onDemand=input.territory==="US"&&/^[1-9][0-9]{0,9}$/.test(row.sourceId)&&row.objectKey===null&&row.assetHash===null&&row.sourceUrl==="https://www.gutenberg.org/ebooks/"+row.sourceId+".epub3.images";
    if(!stored&&!onDemand)continue;
    row.readingState=stored?"stored":"on-demand";
    if(sql.exec("SELECT 1 FROM cove_legal_fences WHERE source_id=? AND territory IN (?,'*') AND verdict='deny' LIMIT 1",row.sourceId,input.territory).toArray().length)continue;
    if(sql.exec("SELECT 1 FROM cove_publication_commands WHERE product_id=? AND state='pending' LIMIT 1",row.productId).toArray().length)continue;
    if(sql.exec("SELECT 1 FROM cove_commercial_subject_denials WHERE subject_kind='grant' AND subject_id=? LIMIT 1",row.grantId).toArray().length)continue;
    if(sql.exec("SELECT 1 FROM cove_commercial_authority WHERE product_id=? AND verdict='deny' LIMIT 1",row.productId).toArray().length)continue;
    allowed.push(row);
  }
  return allowed.filter((row,i)=>allowed.findIndex(x=>x.productId===row.productId)===i);
}
async function recoveryOwnerRows(env,territory,ids){
  if(!territory||!ids.length)return [];
  const response=await ownerCall(env,recoveryFreePath,{territory,ids});
  if(!response.ok)throw Error("existing_free_owner_unavailable");
  const data=await response.json();
  if(!Array.isArray(data.rows))throw Error("existing_free_owner_invalid");
  return data.rows;
}
function recoveryProductLookup(ref) {
  if (/^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(ref))
    return ["SELECT id FROM products INDEXED BY sqlite_autoindex_products_1 WHERE id=? AND source_name='gutenberg'",[ref]];
  if (/^prd_[A-Za-z0-9_-]{1,150}$/.test(ref))
    return ["SELECT id FROM products INDEXED BY idx_products_public_id WHERE public_id=? AND public_id IS NOT NULL AND source_name='gutenberg'",[ref]];
  return ["SELECT id FROM products INDEXED BY idx_products_source WHERE source_name='gutenberg' AND source_external_id=?",[ref]];
}
async function recoveryProduct(env,ref) {
  if(!/^(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90}|prd_[A-Za-z0-9_-]{1,150})$/.test(ref))return null;
  const [sql,binds]=recoveryProductLookup(ref);
  const row=await env.PRIMARY_DB.prepare(sql).bind(...binds).first();
  return row&&/^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(row.id)?row.id:null;
}
function recoveryAvailableBook(book,row){
  return {...book,productId:row.productId,editionId:row.editionId,sourceExternalId:row.sourceId,sourceName:"gutenberg",copyright:false,offer:{type:"public-domain",amountMinor:0,currency:row.currency},downloadable:!!row.downloadable,readingAvailability:{state:row.readingState},formats:{...book.formats,"application/epub+zip":"/api/fore/books/"+encodeURIComponent(row.publicId||row.productId)+"/epub"}};
}
async function recoveryCatalog(env,request,response){
  if(!response.ok)return response;
  const data=await response.json();
  if(!data.results.length){delete data.warning;return recoveryJson(data);}
  const ids=data.results.map(b=>"prd_gutenberg_"+b.sourceExternalId).filter(id=>/^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(id));
  const allowed=await recoveryOwnerRows(env,recoveryTerritory(request),ids);
  const byId=new Map(allowed.map(r=>[r.productId,r]));
  data.results=data.results.map(b=>{const r=byId.get("prd_gutenberg_"+b.sourceExternalId);return r?recoveryAvailableBook(b,r):b;});
  delete data.warning;data.search.backend="d1-free-rights";
  return recoveryJson(data);
}
async function recoveryFile(env,sql,input){
  if(!input||typeof input.productId!=="string"||typeof input.download!=="boolean")return recoveryJson({error:"Invalid book."},400);
  const scope={territory:input.territory,ids:[input.productId]};
  const rows=await recoveryFreeRows(env,sql,scope),row=rows[0];
  if(!row||(input.download&&!row.downloadable))return recoveryJson({error:"This edition is unavailable in your storefront."},451);
  let bytes;
  if(row.readingState==="stored"){
    const object=await env.BUCKET.get(row.objectKey);
    if(!object)return recoveryJson({error:"This EPUB is not currently stored."},404);
    if(object.size>25*1024*1024)return recoveryJson({error:"EPUB exceeds the file size limit."},413);
    bytes=new Uint8Array(await bounded(new Response(object.body),25*1024*1024));
    await validateStoredEpub(bytes);
    if(await sha256Hex(bytes)!==row.assetHash)return recoveryJson({error:"Stored EPUB integrity verification failed."},503);
  }else{
    // Existing vetted US public-domain source only. No regional or paid fallback.
    const upstream=await fetchGutenbergEpub(row.sourceUrl,env,"pg_us");
    if(!upstream.ok){await upstream.body?.cancel();return recoveryJson({error:"The original public-domain EPUB source is temporarily unavailable."},502);}
    bytes=await bounded(upstream,25*1024*1024);
    await validateStoredEpub(bytes);
  }
  const latest=(await recoveryFreeRows(env,sql,scope))[0];
  if(!latest||latest.assetHash!==row.assetHash||latest.objectKey!==row.objectKey||latest.sourceUrl!==row.sourceUrl||(input.download&&!latest.downloadable))return recoveryJson({error:"This edition is no longer available."},451);
  return new Response(bytes,{headers:{"content-type":"application/epub+zip","content-length":String(bytes.length),"cache-control":"private, no-store","content-disposition":(input.download?"attachment":"inline")+'; filename="fore-'+row.sourceId+'.epub"',"x-cove-asset-version":String(row.versionNumber),"x-content-type-options":"nosniff"}});
}
async function recoveryGrant(env,sql,input){
  if(!input||!ownerUserIdPattern.test(input.userId||"")||!/^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/.test(input.productId||""))return recoveryJson({error:"Invalid library acquisition."},400);
  const scope={territory:input.territory,ids:[input.productId]};
  const row=(await recoveryFreeRows(env,sql,scope))[0];
  if(!row)return recoveryJson({error:"Public-domain access unavailable."},451);
  const at=new Date().toISOString();
  const result=await env.PRIMARY_DB.prepare("INSERT INTO entitlements(id,user_id,product_id,entitlement_type,status,source,granted_at,updated_at) SELECT ?,?,p.id,'public-domain','active','gutenberg',?,? FROM products p JOIN gutenberg_source_cache c ON c.id=? WHERE p.id=? AND p.source_name='gutenberg' AND c.id=p.source_external_id AND c.rights_status='public-domain' AND c.commercial_use_status='approved' AND c.ingest_status='active' AND c.rights_evidence_id IS NOT NULL AND EXISTS(SELECT 1 FROM json_each(c.rights_territories_json) j WHERE upper(j.value)=?) AND NOT EXISTS(SELECT 1 FROM entitlements prior WHERE prior.user_id=? AND prior.product_id=p.id AND prior.entitlement_type='public-domain' AND prior.status='revoked') ON CONFLICT(user_id,product_id,entitlement_type) WHERE status='active' DO NOTHING").bind(crypto.randomUUID(),input.userId,at,at,row.sourceId,row.productId,input.territory,input.userId).run();
  const live=await env.PRIMARY_DB.prepare("SELECT 1 ok FROM entitlements WHERE user_id=? AND product_id=? AND entitlement_type='public-domain' AND status='active' LIMIT 1").bind(input.userId,row.productId).first();
  if(!live||!(await recoveryFreeRows(env,sql,scope)).length)return recoveryJson({error:"Library acquisition denied."},451);
  return recoveryJson({schema:"cove.owner-free-library-entitlement.v1",ownerFirst:true,userId:input.userId,productId:row.productId,saved:true,applied:Number(result.meta?.changes||0)===1});
}


```

### catalog

```js
async function quarantineCatalogResponse(request, db) {
  const p=new URL(request.url).searchParams;
  const reply=(body,status=200)=>Response.json(body,{status,headers:{"cache-control":"private, no-store"}});
  const page=Number(p.get("page")||1),limit=Number(p.get("limit")||24);
  const q=(p.get("q")||p.get("search")||"").trim().toLowerCase();
  const sort=p.get("sort")||(q?"relevance":"popular");
  const languages=p.getAll("language").flatMap(v=>v.split(",")).filter(v=>v&&v!=="all");
  const formats=p.getAll("format").flatMap(v=>v.split(",")).filter(v=>v&&v!=="all");
  if(!Number.isInteger(page)||page<1||page>500||!Number.isInteger(limit)||limit<1||limit>60||q.length>160||languages.length>12||languages.some(v=>!/^[a-zA-Z0-9-]{2,16}$/.test(v))||formats.length>6)return reply({error:"Invalid catalog search."},400);
  let input;
  try{input=parseSearchInput(new URL(request.url));}catch{return reply({error:"Invalid catalog filters."},400);}
  const territory=recoveryTerritory(request);
  const empty=()=>reply({results:[],count:0,countPending:false,next:null,cached:false,search:{queryId:null,backend:"d1-free-rights",processingTimeMs:0,pageSize:limit}});
  if(!["US","AU"].includes(territory))return empty();
  if(input.deals||input.preorder||input.subscription||input.library||input.minPrice>0||input.sort==="coming_soon"||(input.formats.length&&!input.formats.includes("ebook")))return empty();
  const filters=buildSqlFilters({...input,territory:"",currency:"",subscription:undefined,library:undefined,deals:undefined});
  const where=[...filters.where,"p.source_name='gutenberg'","p.format='ebook'","e.release_status='available'"];
  const values=[...filters.binds];
  if(territory==="AU")where.push("p.id>='prd_gutenberg_pgau_' AND p.id<'prd_gutenberg_pgau`'");
  if(territory==="US")where.push("p.id>='prd_gutenberg_0' AND p.id<'prd_gutenberg_:'");
  if(q){
    const words=q.match(/[\p{L}\p{N}]+/gu)||[];
    if(!words.length||words.length>12)return reply({error:"Invalid catalog search."},400);
    where.push("catalog_search_fts MATCH ?");
    values.push('{title contributors_text isbn13} : ('+words.map(word=>'"'+word+'"').join(" AND ")+')');
  }
  const indexes={popular:"idx_search_popular_stable",bestselling:"idx_search_popular_stable",added:"idx_search_added_effective_stable",trending:"idx_search_fore_trending",most_read:"idx_search_fore_read",most_wishlisted:"idx_search_fore_wishlist",rating:"idx_search_fore_rating",top_rated:"idx_search_fore_rating"};
  const index=indexes[input.sort]||"";
  const base=q?"catalog_search_fts CROSS JOIN catalog_search_documents d ON d.product_id=catalog_search_fts.product_id":"catalog_search_documents d"+(index?" INDEXED BY "+index:"");
  const joins=(!q&&territory==="AU"?" FROM products p INDEXED BY sqlite_autoindex_products_1 CROSS JOIN catalog_search_documents d ON d.product_id=p.id CROSS JOIN editions e ON e.id=p.edition_id":" FROM "+base+" CROSS JOIN products p ON p.id=d.product_id CROSS JOIN editions e ON e.id=p.edition_id");
  const from=joins+" LEFT JOIN publishers pub ON pub.id=e.publisher_id WHERE "+where.join(" AND ");
  const order=input.sort==="relevance"&&q?"rank":input.sort==="price_asc"||input.sort==="price_desc"?"d.title COLLATE NOCASE,d.product_id":d1Sort(input,false)+",d.product_id";
  const result=await db.prepare("SELECT COALESCE(p.public_id,p.id) public_id,e.public_id edition_public_id,e.title,e.language,e.id edition_id,p.source_external_id,(SELECT av.source_url FROM digital_assets da JOIN asset_versions av ON av.id=da.current_version_id WHERE da.edition_id=e.id AND da.kind='cover' LIMIT 1) cover_url,(SELECT json_group_array(c.name) FROM edition_contributors ec JOIN contributors c ON c.id=ec.contributor_id WHERE ec.edition_id=e.id AND ec.role='author') authors_json"+from+" ORDER BY "+order+" LIMIT ? OFFSET ?").bind(...values,limit+1,(page-1)*limit).all();
  const hasNext=result.results.length>limit;
  const count=(page-1)*limit+Math.min(result.results.length,limit)+(hasNext?1:0);
  const results=result.results.slice(0,limit).map(r=>({id:r.public_id,publicProductId:r.public_id,publicEditionId:r.edition_public_id||undefined,editionId:r.edition_id,sourceExternalId:r.source_external_id,sourceName:'gutenberg',title:r.title,authors:(JSON.parse(r.authors_json||"[]")).map(name=>({name})),languages:[r.language],subjects:[],bookshelves:[],formats:sourceCover(r),download_count:0,downloadable:false,readingAvailability:{state:"unavailable"}}));
  p.delete("_vercel_share");p.set("page",String(page+1));
  return reply({results,count,countPending:hasNext,next:hasNext&&page<500?"/api/fore/catalog?"+p.toString():null,cached:false,warning:"Catalog metadata only. Reading, downloads and purchases are unavailable while distribution rights are verified.",search:{queryId:null,backend:"metadata-only",processingTimeMs:0,pageSize:limit}});
}


```

### counts

```js
async function presentationTaxonomyCounts(db, territory3, language, queryLive, nowMs = () => Date.now(), defer, state2) {
  const territoryCode = territory3.toUpperCase();
  const localeCode = language.toLowerCase();
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify([territoryCode, localeCode]))
  );
  const hash7 = [...new Uint8Array(bytes)].map((n) => n.toString(16).padStart(2, "0")).join("");
  const key4 = PREFIX + hash7;
  const refreshKey = GLOBAL_REFRESH_KEY;
  const now15 = nowMs();
  if (db.covePrimaryOnlyReadTransport)
    defer = void 0;
  try {
    const cached = await db.prepare("SELECT body,expires_at FROM api_cache WHERE key=?").bind(key4).first();
    const counts = cached ? validatedCounts(cached.body) : null;
    const expiresAt2 = Number(cached?.expires_at || 0);
    if (defer) {
      if (!counts || expiresAt2 - now15 <= REFRESH_EARLY_MS) {
        defer(
          refreshPresentationCounts(db, key4, refreshKey, queryLive, nowMs).catch(() => {
            console.warn("Presentation taxonomy refresh unavailable");
          })
        );
      }
      if (counts && expiresAt2 + MAX_STALE_MS > now15) return counts;
      if (state2) state2.pending = true;
      return [];
    }
    if (hasProductionQuarantineBusinessDb(db)) { if(state2)state2.pending=true; return []; }
    if (counts && expiresAt2 > now15) return counts;
  } catch {
    if (defer) {
      if (state2) state2.pending = true;
      return [];
    }
  }
  if(hasProductionQuarantineBusinessDb(db)){if(state2)state2.pending=true;return [];}
  const live2 = await queryLive();
  try {
    await writeCatalogCache(db, key4, JSON.stringify(live2), nowMs() + TTL_MS, PREFIX, MAX_ENTRIES);
  } catch {
  }
  return live2;
}

```

### shelf

```js
var producerRankedCandidateSql = `WITH possible_country_allow AS MATERIALIZED (
  SELECT 1 allowed_candidate
  FROM rights_grant_territories rgt INDEXED BY idx_rights_grant_territories_lookup
  JOIN rights_grants rg ON rg.id=rgt.grant_id
  WHERE rgt.territory_code IN (?,?,?,?)
    AND rg.sales_channel='retail' AND rg.status='active' AND rg.decision='allow'
  LIMIT 1
), bounded_candidates AS MATERIALIZED (SELECT d.* FROM possible_country_allow gate CROSS JOIN catalog_search_documents d INDEXED BY idx_search_popular_stable WHERE d.currency=? AND d.availability='available' AND d.suppressed=0 ORDER BY d.fore_bestseller_score DESC,d.external_book_id,d.product_id LIMIT 512)
SELECT d.product_id
FROM bounded_candidates d
JOIN products p ON p.id=d.product_id JOIN editions e ON e.id=p.edition_id
WHERE p.storefront_status='active' AND p.source_name<>'upload'
  AND e.release_status IN ('available','preorder')
  AND EXISTS (
    SELECT 1 FROM retail_product_availability_rows rpa
    WHERE rpa.product_id=p.id AND rpa.territory_code=?
  )
ORDER BY d.fore_bestseller_score DESC,d.external_book_id ASC,d.product_id ASC LIMIT ?`;

```

### flags

```js
async function territorialChannelFlags(db, productId4, territory3) {
  if(hasProductionQuarantineBusinessDb(db))return {subscriptionEligible:false,libraryEligible:false};
  const rows = await db.prepare(
    `SELECT sales_channel FROM product_channel_availability WHERE product_id=? AND territory_code=upper(?) AND sales_channel IN ('subscription','library')`
  ).bind(productId4, territory3).all();
  const channels = new Set(rows.results.map((r) => String(r.sales_channel)));
  return {
    subscriptionEligible: channels.has("subscription"),
    libraryEligible: channels.has("library")
  };
}

```

### dispatch

```js
if ([recoveryFreePath,recoveryFilePath,recoveryGrantPath].includes(route)&&new URL(request.url).origin==="https://legal-authority.internal"){
        try{
          const input=await body2(request,16000);
          if(route===recoveryFreePath){const rows=await recoveryFreeRows(env,storage2.sql,input);return recoveryJson({rows:rows.map(({objectKey,assetHash,sourceUrl,...row})=>row)});}
          if(route===recoveryFilePath)return await recoveryFile(env,storage2.sql,input);
          return await recoveryGrant(env,storage2.sql,input);
        }catch(error){console.warn("Existing public domain recovery failed",error instanceof Error?error.message:"unknown");return recoveryJson({error:"Public-domain service temporarily unavailable."},503);}
      }
      
```


Integrate into typed source before exact-main rebuild; these excerpts supersede the corresponding sections of the earlier incident receipt. The serving deployment is live already. Do not promote a build that lacks these changes.
