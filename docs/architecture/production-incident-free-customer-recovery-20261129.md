# Live free-customer recovery — November 29, 2026

This is the actual emergency production module delta, not an exact-main release build. The preceding catalog and cover recovery version was 38bb06ed-9ad1-4296-9645-2af072bbb269, SHA-256 bafccb72d7c179bdcbd328fb8fa43912a19f50cef10e680ba69ad09c426aab73. The active consolidated owner is 347baf8b-55f5-4b10-b005-30f19fec23d2, SHA-256 d940dd92106ba1692e5e66f5347918ceae907e3995784843764ea0b4c57c95. All 53 binding identities were inherited unchanged. The persistence gateway remains D1-unbound. No baseline signature, rights grant, source evidence, withdrawal tombstone, or offer was fabricated or altered.

The separate compatibility path recognizes only numeric PG US source products with active free offers, current source evidence, stored EPUB hash and no actual owner-side hold. It does not certify the all-deny baseline as positive. Paid commerce and unsupported regional scopes remain denied. Original book detail and authenticated library handlers are reused; the EPUB route validates the stored archive and hash and rechecks owner authorization before serving. User-specific library acquisition has not been exercised with an authenticated browser. First and second catalog pages served 24 available books each; Frankenstein detail and read/download returned 200; search returned 200 on successful attempts but intermittent D1 overload remains. Do not describe as release-certified.

## Module additions (exact deployed excerpts)

```js
const recoveryFreePath = "/production/existing-free-authorizations";
const recoveryFilePath = "/production/existing-free-epub";
const recoveryGrantPath = "/catalog/private-grant-free-library";
const recoveryFreeSql = "SELECT p.id productId,p.public_id publicId,p.source_external_id sourceId,e.id editionId,av.object_key objectKey,av.sha256 assetHash,da.downloadable downloadable,g.id grantId,sm.default_currency currency,av.version_number versionNumber\nFROM products p JOIN editions e ON e.id=p.edition_id JOIN gutenberg_source_cache c ON c.id=p.source_external_id\nJOIN rights_grants g ON g.edition_id=e.id JOIN rights_grant_territories gt ON gt.grant_id=g.id\nJOIN gutenberg_rights_evidence ge ON ge.id=g.source_evidence_id AND ge.cache_id=c.id AND ge.source_id=c.source_id AND ge.source_item_id=c.source_item_id\nJOIN digital_assets da ON da.edition_id=e.id AND da.kind='epub' JOIN asset_versions av ON av.id=da.current_version_id AND av.asset_id=da.id\nJOIN storefront_markets sm ON sm.country_code=gt.territory_code\nWHERE p.id IN (__IDS__) AND p.source_name='gutenberg' AND p.id='prd_gutenberg_'||c.id AND e.id='ed_gutenberg_'||c.id AND p.format='ebook' AND p.storefront_status='active' AND e.release_status='available'\nAND c.rights_status='public-domain' AND c.commercial_use_status='approved' AND c.ingest_status='active' AND c.copyright=0 AND c.source_id='pg_us'\nAND c.rights_evidence_id=ge.id AND ge.status='approved' AND ge.determination='public-domain' AND ge.territory_code=gt.territory_code AND EXISTS(SELECT 1 FROM json_each(c.rights_territories_json) jt WHERE upper(jt.value)=gt.territory_code)\nAND gt.territory_code=? AND sm.market_status='active' AND g.status='active' AND g.decision='allow' AND g.license_type='public-domain' AND g.source='gutenberg-'||c.source_id||'-public-domain' AND g.format='ebook' AND g.sales_channel='retail' AND g.contract_id IS NULL AND g.contract_version_id IS NULL AND g.drm_requirement='none' AND (g.starts_at IS NULL OR g.starts_at<=?) AND (g.ends_at IS NULL OR g.ends_at>?)\nAND NOT EXISTS(SELECT 1 FROM rights_grants other JOIN rights_grant_territories ot ON ot.grant_id=other.id WHERE other.edition_id=e.id AND other.format='ebook' AND other.sales_channel='retail' AND ot.territory_code=gt.territory_code AND other.status='active' AND (other.starts_at IS NULL OR other.starts_at<=?) AND (other.ends_at IS NULL OR other.ends_at>?) AND (other.decision='deny' OR other.contract_id IS NOT NULL OR other.license_type<>'public-domain'))\nAND EXISTS(SELECT 1 FROM offers o WHERE o.product_id=p.id AND o.active=1 AND o.sales_channel='retail' AND o.offer_type='public-domain' AND o.amount_minor=0 AND (o.starts_at IS NULL OR o.starts_at<=?) AND (o.ends_at IS NULL OR o.ends_at>?))\nAND NOT EXISTS(SELECT 1 FROM offers o WHERE o.product_id=p.id AND o.active=1 AND o.sales_channel='retail' AND o.amount_minor<>0 AND (o.starts_at IS NULL OR o.starts_at<=?) AND (o.ends_at IS NULL OR o.ends_at>?))\nAND av.object_key IS NOT NULL AND length(av.sha256)=64 AND da.drm_status='none' AND e.drm_status='none'";
function recoveryTerritory(request) {
  const territory = (request.headers.get("x-cove-client-country") || "").toUpperCase();
  return /^[A-Z]{2}$/.test(territory) && !["ZZ","XX","T1"].includes(territory) ? territory : null;
}
function recoveryJson(body,status=200) {
  return Response.json(body,{status,headers:{"cache-control":"private, no-store","x-content-type-options":"nosniff"}});
}
async function recoveryFreeRows(env,sql,input) {
  if (!input || !/^[A-Z]{2}$/.test(input.territory||"") || !Array.isArray(input.ids) || input.ids.length>60 || input.ids.some(id=>typeof id!=="string"||!/^prd_gutenberg_[1-9][0-9]{0,9}$/.test(id))) throw Error("free_scope_invalid");
  const ids=[...new Set(input.ids)];
  if(!ids.length||marketIsWithdrawn(sql,input.territory))return [];
  const clock=baselineClock(sql);
  const at=new Date().toISOString();
  const result=await env.PRIMARY_DB.prepare(recoveryFreeSql.replace("__IDS__",ids.map(()=>"?").join(","))).bind(...ids,input.territory,at,at,at,at,at,at,at,at).all();
  const now=baselineClock(sql);
  if(now.ownerEpoch!==clock.ownerEpoch||now.withdrawalSequence!==clock.withdrawalSequence||marketIsWithdrawn(sql,input.territory))return [];
  const allowed=[];
  for(const row of result.results){
    if(!/^[a-f0-9]{64}$/.test(row.assetHash||"")||row.objectKey!=="epubs/"+row.sourceId+".epub")continue;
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
async function recoveryProduct(env,ref) {
  if(!/^(?:[1-9][0-9]{0,9}|prd_[A-Za-z0-9_-]{1,150})$/.test(ref))return null;
  const row=await env.PRIMARY_DB.prepare("SELECT id FROM products WHERE source_name='gutenberg' AND (id=? OR public_id=? OR source_external_id=?) LIMIT 1").bind(ref,ref,ref).first();
  return row&&/^prd_gutenberg_[1-9][0-9]{0,9}$/.test(row.id)?row.id:null;
}
function recoveryAvailableBook(book,row){
  return {...book,productId:row.productId,editionId:row.editionId,sourceExternalId:row.sourceId,sourceName:"gutenberg",copyright:false,offer:{type:"public-domain",amountMinor:0,currency:row.currency},downloadable:!!row.downloadable,readingAvailability:{state:"stored"},formats:{...book.formats,"application/epub+zip":"/api/fore/books/"+encodeURIComponent(row.publicId||row.productId)+"/epub"}};
}
async function recoveryCatalog(env,request,response){
  if(!response.ok)return response;
  const data=await response.json();
  const ids=data.results.map(b=>"prd_gutenberg_"+b.sourceExternalId).filter(id=>/^prd_gutenberg_[1-9][0-9]{0,9}$/.test(id));
  const allowed=await recoveryOwnerRows(env,recoveryTerritory(request),ids);
  const byId=new Map(allowed.map(r=>[r.productId,r]));
  data.results=data.results.map(b=>{const r=byId.get("prd_gutenberg_"+b.sourceExternalId);return r?recoveryAvailableBook(b,r):b;});
  if(allowed.length){delete data.warning;data.search.backend="d1-free-rights";}
  return recoveryJson(data);
}
async function recoveryFile(env,sql,input){
  if(!input||typeof input.productId!=="string"||typeof input.download!=="boolean")return recoveryJson({error:"Invalid book."},400);
  const scope={territory:input.territory,ids:[input.productId]};
  const rows=await recoveryFreeRows(env,sql,scope),row=rows[0];
  if(!row||(input.download&&!row.downloadable))return recoveryJson({error:"This edition is unavailable in your storefront."},451);
  const object=await env.BUCKET.get(row.objectKey);
  if(!object)return recoveryJson({error:"This EPUB is not currently stored."},404);
  if(object.size>25*1024*1024)return recoveryJson({error:"EPUB exceeds the file size limit."},413);
  const bytes=new Uint8Array(await bounded(new Response(object.body),25*1024*1024));
  await validateStoredEpub(bytes);
  if(await sha256Hex(bytes)!==row.assetHash)return recoveryJson({error:"Stored EPUB integrity verification failed."},503);
  const latest=(await recoveryFreeRows(env,sql,scope))[0];
  if(!latest||latest.assetHash!==row.assetHash||latest.objectKey!==row.objectKey||(input.download&&!latest.downloadable))return recoveryJson({error:"This edition is no longer available."},451);
  return new Response(bytes,{headers:{"content-type":"application/epub+zip","content-length":String(bytes.length),"cache-control":"private, no-store","content-disposition":(input.download?"attachment":"inline")+'; filename="fore-'+row.sourceId+'.epub"',"x-cove-asset-version":String(row.versionNumber),"x-content-type-options":"nosniff"}});
}
async function recoveryGrant(env,sql,input){
  if(!input||!ownerUserIdPattern.test(input.userId||"")||!/^prd_gutenberg_[1-9][0-9]{0,9}$/.test(input.productId||""))return recoveryJson({error:"Invalid library acquisition."},400);
  const scope={territory:input.territory,ids:[input.productId]};
  const row=(await recoveryFreeRows(env,sql,scope))[0];
  if(!row)return recoveryJson({error:"Public-domain access unavailable."},451);
  const at=new Date().toISOString();
  const result=await env.PRIMARY_DB.prepare("INSERT INTO entitlements(id,user_id,product_id,entitlement_type,status,source,granted_at,updated_at) SELECT ?,?,p.id,'public-domain','active','gutenberg',?,? FROM products p JOIN gutenberg_source_cache c ON c.id=? WHERE p.id=? AND p.source_name='gutenberg' AND c.source_item_id=p.source_external_id AND c.rights_status='public-domain' AND c.commercial_use_status='approved' AND c.ingest_status='active' AND c.rights_evidence_id IS NOT NULL AND EXISTS(SELECT 1 FROM json_each(c.rights_territories_json) j WHERE upper(j.value)=?) AND NOT EXISTS(SELECT 1 FROM entitlements prior WHERE prior.user_id=? AND prior.product_id=p.id AND prior.entitlement_type='public-domain' AND prior.status='revoked') ON CONFLICT(user_id,product_id,entitlement_type) WHERE status='active' DO NOTHING").bind(crypto.randomUUID(),input.userId,at,at,row.sourceId,row.productId,input.territory,input.userId).run();
  const live=await env.PRIMARY_DB.prepare("SELECT 1 ok FROM entitlements WHERE user_id=? AND product_id=? AND entitlement_type='public-domain' AND status='active' LIMIT 1").bind(input.userId,row.productId).first();
  if(!live||!(await recoveryFreeRows(env,sql,scope)).length)return recoveryJson({error:"Library acquisition denied."},451);
  return recoveryJson({schema:"cove.owner-free-library-entitlement.v1",ownerFirst:true,userId:input.userId,productId:row.productId,saved:true,applied:Number(result.meta?.changes||0)===1});
}


```

## Authenticated private DO dispatch addition

```js
if ([recoveryFreePath,recoveryFilePath,recoveryGrantPath].includes(route)&&new URL(request.url).origin==="https://legal-authority.internal"){
        try{
          const input=await body2(request,16000);
          if(route===recoveryFreePath){const rows=await recoveryFreeRows(env,storage2.sql,input);return recoveryJson({rows:rows.map(({objectKey,assetHash,...row})=>row)});}
          if(route===recoveryFilePath)return await recoveryFile(env,storage2.sql,input);
          return await recoveryGrant(env,storage2.sql,input);
        }catch(error){console.warn("Existing public domain recovery failed",error instanceof Error?error.message:"unknown");return recoveryJson({error:"Public-domain service temporarily unavailable."},503);}
      }
      
```

## Customer entrypoint addition

```js
const path=new URL(request.url).pathname;
      const bookMatch=request.method==="GET"&&path.match(/^\/api\/fore\/books\/([A-Za-z0-9_-]{1,160})(?:\/(detail|epub|download\/epub|preview\/epub))?$/);
      if(bookMatch){
        const territory=recoveryTerritory(request);
        if(!territory)return recoveryJson({error:"Storefront territory unavailable."},451);
        const id=await recoveryProduct(env,bookMatch[1]);
        if(!id)return recoveryJson({error:"Edition unavailable."},451);
        if(bookMatch[2]&&bookMatch[2].endsWith("epub"))return await ownerCall(env,recoveryFilePath,{territory,productId:id,download:bookMatch[2]==="download/epub"});
        const allowed=(await recoveryOwnerRows(env,territory,[id]))[0];
        if(!allowed)return recoveryJson({error:"Edition unavailable in this storefront."},451);
        const response=await persistence_backend_worker_default.fetch(request,nativeBusinessEnv(env,env.LEGAL_AUTHORITY.getByName(PRODUCTION_OWNER_OBJECT2)),this.ctx);
        if(!response.ok)return response;
        const data=await response.json();
        if(!(await recoveryOwnerRows(env,territory,[id])).length)return recoveryJson({error:"Edition unavailable."},451);
        if(data.book){
          data.book=recoveryAvailableBook(data.book,allowed);
          if(data.commerce){data.commerce.offer=data.book.offer;data.commerce.available=true;data.commerce.canReadFull=true;}
          if(Array.isArray(data.editions))data.editions=data.editions.filter(e=>e.productId===id);
          return recoveryJson(data);
        }
        return recoveryJson(recoveryAvailableBook(data,allowed));
      }
      const customer = ["GET /api/fore/taxonomy","GET /api/fore/search/suggest","POST /api/fore/library","GET /api/fore/bookmarks","POST /api/fore/bookmarks","POST /api/fore/annotations","POST /api/fore/definitions","POST /api/fore/sync/push","POST /api/fore/sync/pull"].includes(request.method+" "+path);
      if(!customer&&!quarantineBusinessRoute(request))return quarantineUnavailable();
```

Catalog dispatch uses `return await recoveryCatalog(env,request,await quarantineCatalogResponse(request,business.DB));`.

## Account projection

```js
async function quarantineAccountResponse(response,env,request) {
  if (!response.ok) return response;
  const account = await response.json();
  if (!Array.isArray(account.library) || account.library.some(row=>!row || !row.book))
    throw Error("quarantine_account_projection_invalid");
  const headers=new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.delete("etag");
  headers.set("cache-control","private, no-store");
  const ids=[...new Set(account.library.map(row=>row.book.productId).filter(id=>typeof id==="string"&&/^prd_gutenberg_[1-9][0-9]{0,9}$/.test(id)))];
  const territory=recoveryTerritory(request),byId=new Map();
  // Bound recovery work; unavailable batches do not erase the private library.
  for(let i=0;i<Math.min(ids.length,600);i+=60){
    try{for(const r of await recoveryOwnerRows(env,territory,ids.slice(i,i+60)))byId.set(r.productId,r);}catch{break;}
  }
  return Response.json({...account,library:account.library.map(row=>{
    const allowed=byId.get(row.book.productId);
    if(allowed)return {...row,book:recoveryAvailableBook(row.book,allowed)};
    return {...row,book:quarantineBookMetadata(row.book)};
  })},{status:response.status,headers});
}

```

Call with `quarantineAccountResponse(response,env,request)`.

These excerpts preserve the exact emergency source delta for subsequent typed source integration. Do not promote a fresh build that lacks the recovery, and do not claim source/build parity until integrated and verified. Existing CI receipt remains historical.
