/* eslint-disable prettier/prettier -- closed bibliographic projection, not a legal authorization */
import type { CatalogDB } from "../features/fore/catalog-model.server";
import type { CatalogBook } from "../features/fore/client";
export function quarantineUnavailable() {
  return Response.json({error:"This service is temporarily unavailable while Cove verifies distribution rights."},{status:451,headers:{"cache-control":"private, no-store"}});
}
export function quarantineBookMetadata(book: CatalogBook): CatalogBook {
  return {id:book.id,productId:book.productId,sourceExternalId:book.sourceExternalId,publicProductId:book.publicProductId,publicEditionId:book.publicEditionId,title:book.title,authors:(book.authors||[]).map(a=>({name:a.name})),languages:book.languages||[],subjects:[],bookshelves:[],formats:{},download_count:0,downloadable:false,readingAvailability:{state:"unavailable"}};
}
// Preserve verified account identity, annotations, bookmarks and response
// cookies. Only the original account handler's successful library DTOs are
// projected; no delivery capability or offer crosses this boundary.
export async function quarantineAccountResponse(response: Response) {
  if (!response.ok) return response;
  const account = await response.json() as {library?: Array<{book:CatalogBook}>};
  if (!Array.isArray(account.library) || account.library.some(row=>!row || !row.book))
    throw Error("quarantine_account_projection_invalid");
  const headers=new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.delete("etag");
  headers.set("cache-control","private, no-store");
  return Response.json({...account,library:account.library.map(row=>({...row,book:quarantineBookMetadata(row.book)}))},{status:response.status,headers});
}
type MetadataRow={public_id:string;edition_public_id:string|null;title:string;language:string;authors_json:string;edition_id:string;source_external_id:string;cover_url:string|null};
function sourceCover(row:MetadataRow):Record<string,string>{
  const id=row.source_external_id;
  if(!/^[1-9][0-9]{0,8}$/.test(id)||row.edition_id!=="ed_gutenberg_"+id)return {};
  const cover=row.cover_url;
  const expected="https://www.gutenberg.org/cache/epub/"+id+"/pg"+id+".cover.";
  if(typeof cover!=="string"||!cover.startsWith(expected)||!["small.jpg","medium.jpg","large.jpg"].includes(cover.slice(expected.length)))return {};
  return {"image/jpeg":cover};
}
export async function quarantineCatalogResponse(request: Request, db: CatalogDB) {
  const p=new URL(request.url).searchParams;
  const reply=(body: unknown,status=200)=>Response.json(body,{status,headers:{"cache-control":"private, no-store"}});
  const page=Number(p.get("page")||1),limit=Number(p.get("limit")||24);
  const q=(p.get("q")||p.get("search")||"").trim().toLowerCase();
  const sort=p.get("sort")||(q?"relevance":"popular");
  const languages=p.getAll("language").flatMap(v=>v.split(",")).filter(v=>v&&v!=="all");
  const formats=p.getAll("format").flatMap(v=>v.split(",")).filter(v=>v&&v!=="all");
  if(!Number.isInteger(page)||page<1||page>500||!Number.isInteger(limit)||limit<1||limit>60||q.length>160||languages.length>12||languages.some(v=>!/^[a-zA-Z0-9-]{2,16}$/.test(v))||formats.length>6)return reply({error:"Invalid catalog search."},400);
  const permitted=new Set(["search","q","page","limit","sort","currency","language","format","_vercel_share"]);
  if([...p.keys()].some(k=>!permitted.has(k))||!["popular","relevance"].includes(sort))return reply({error:"Only title, author, language and format browsing (popular or relevance order) is available during rights verification."},451);
  const where=["p.source_name='gutenberg'","p.storefront_status='active'","d.suppressed=0","e.release_status='available'"];
  const values: unknown[]=[];
  if(q){
    const words=q.match(/[\p{L}\p{N}]+/gu)||[];
    if(!words.length||words.length>12)return reply({error:"Invalid catalog search."},400);
    where.push("catalog_search_fts MATCH ?");
    values.push('{title contributors_text isbn13} : ('+words.map(word=>'"'+word+'"').join(" AND ")+')');
  }
  if(languages.length){where.push("lower(e.language) IN ("+languages.map(()=>"?").join(",")+")");values.push(...languages.map(v=>v.toLowerCase()));}
  if(formats.length&&!formats.includes("ebook"))where.push("1=0");
  const base=q?"catalog_search_fts CROSS JOIN catalog_search_documents d ON d.product_id=catalog_search_fts.product_id":"catalog_search_documents d INDEXED BY idx_search_popular_stable";
  const from=" FROM "+base+" CROSS JOIN products p ON p.id=d.product_id CROSS JOIN editions e ON e.id=p.edition_id WHERE "+where.join(" AND ");
  const order=q?"rank":"d.fore_bestseller_score DESC,d.external_book_id,d.product_id";
  const result=await db.prepare("SELECT COALESCE(p.public_id,p.id) public_id,e.public_id edition_public_id,e.title,e.language,e.id edition_id,p.source_external_id,(SELECT av.source_url FROM digital_assets da JOIN asset_versions av ON av.id=da.current_version_id WHERE da.edition_id=e.id AND da.kind='cover' LIMIT 1) cover_url,(SELECT json_group_array(c.name) FROM edition_contributors ec JOIN contributors c ON c.id=ec.contributor_id WHERE ec.edition_id=e.id AND ec.role='author') authors_json"+from+" ORDER BY "+order+" LIMIT ? OFFSET ?").bind(...values,limit+1,(page-1)*limit).all<MetadataRow>();
  const hasNext=result.results.length>limit;
  const count=(page-1)*limit+Math.min(result.results.length,limit)+(hasNext?1:0);
  const results=result.results.slice(0,limit).map(r=>({id:r.public_id,publicProductId:r.public_id,publicEditionId:r.edition_public_id||undefined,editionId:r.edition_id,sourceExternalId:r.source_external_id,sourceName:'gutenberg',title:r.title,authors:(JSON.parse(r.authors_json||"[]") as string[]).map(name=>({name})),languages:[r.language],subjects:[],bookshelves:[],formats:sourceCover(r),download_count:0,downloadable:false,readingAvailability:{state:"unavailable"}}));
  p.delete("_vercel_share");p.set("page",String(page+1));
  return reply({results,count,countPending:hasNext,next:hasNext&&page<500?"/api/fore/catalog?"+p.toString():null,cached:false,warning:"Catalog metadata only. Reading, downloads and purchases are unavailable while distribution rights are verified.",search:{queryId:null,backend:"metadata-only",processingTimeMs:0,pageSize:limit}});
}
