/* eslint-disable prettier/prettier -- Closed synthetic fixture, no customer data. */
export const DOCUMENTS=82247;
export const SEED_BATCH=500;
export const DIMENSIONS=`
INSERT INTO publishers VALUES('press','Synthetic Press');
INSERT INTO contributors VALUES('author','Synthetic Author');
INSERT INTO categories VALUES('category','Fiction');
INSERT INTO series VALUES('series','Synthetic Series');
INSERT INTO storefront_taxonomies VALUES('taxonomy','Synthetic taxonomy','1',1,'active');
INSERT INTO storefront_taxonomy_nodes VALUES('node','taxonomy',NULL,'fiction','fiction','Fiction','',0,0,1,0,'','');
INSERT INTO storefront_taxonomy_node_localizations VALUES('node','en','Fiction','','','');
`;
export const ACTIVITY_SOURCE_SCHEMA=`
CREATE TABLE reading_goals(user_id TEXT NOT NULL,year INTEGER NOT NULL,books INTEGER NOT NULL,PRIMARY KEY(user_id,year));
CREATE TABLE reading_sessions(id TEXT NOT NULL,user_id TEXT NOT NULL,book_id TEXT NOT NULL,mode TEXT NOT NULL,started_at TEXT NOT NULL,ended_at TEXT NOT NULL,active_seconds INTEGER NOT NULL,words_read INTEGER DEFAULT 0 NOT NULL,PRIMARY KEY(user_id,id));
CREATE TABLE reading_states(user_id TEXT,product_id TEXT,external_book_id TEXT,in_library INTEGER,status TEXT,progress REAL,cfi TEXT,legacy_shelves_json TEXT,legacy_rating REAL,legacy_review TEXT,review_migrated INTEGER,updated_at TEXT,version INTEGER,PRIMARY KEY(user_id,product_id)) WITHOUT ROWID;
CREATE TABLE reading_progress_events(id TEXT,user_id TEXT,product_id TEXT,source TEXT,progress REAL,cfi TEXT,chapter TEXT,occurred_at TEXT,dedupe_key TEXT,PRIMARY KEY(user_id,id)) WITHOUT ROWID;
CREATE TABLE completion_events(id TEXT,user_id TEXT,product_id TEXT,external_book_id TEXT,finished_at TEXT,PRIMARY KEY(user_id,id)) WITHOUT ROWID;
CREATE TABLE text_bookmarks(id TEXT,user_id TEXT,product_id TEXT,external_book_id TEXT,cfi TEXT,chapter TEXT,label TEXT,excerpt TEXT,progress REAL,publication_version_id TEXT,asset_version_id TEXT,version INTEGER,created_by_client_id TEXT,created_at TEXT,updated_at TEXT,deleted_at TEXT,PRIMARY KEY(user_id,id)) WITHOUT ROWID;
CREATE TABLE wishlist_items(user_id TEXT,product_id TEXT,added_at TEXT,baseline_price_minor INTEGER,last_seen_price_minor INTEGER,last_notified_price_minor INTEGER,currency TEXT,alert_price_drop INTEGER,alert_sale INTEGER,alert_release INTEGER,alert_preorder INTEGER,source_surface TEXT,source_request_id TEXT,converted_at TEXT,updated_at TEXT,PRIMARY KEY(user_id,product_id)) WITHOUT ROWID;
CREATE TABLE wishlist_events(id TEXT,user_id TEXT,product_id TEXT,event_type TEXT,source_surface TEXT,source_request_id TEXT,metadata_json TEXT,created_at TEXT,PRIMARY KEY(user_id,id)) WITHOUT ROWID;
CREATE TABLE reading_journeys(id TEXT,user_id TEXT,completion_event_id TEXT,product_id TEXT,work_id TEXT,title_snapshot TEXT,author_snapshot TEXT,cover_url TEXT,started_at TEXT,finished_at TEXT,elapsed_days INTEGER,session_count INTEGER,read_seconds INTEGER,listen_seconds INTEGER,biggest_day_seconds INTEGER,biggest_day_date TEXT,favorite_hour INTEGER,highlights_count INTEGER,notes_count INTEGER,bookmarks_count INTEGER,rating_steps INTEGER,review_excerpt TEXT,visibility TEXT,share_token TEXT,theme TEXT,show_rating INTEGER,show_time INTEGER,show_dates INTEGER,show_pace INTEGER,show_cover INTEGER,favorite_quote TEXT,short_review TEXT,generated_at TEXT,updated_at TEXT,version INTEGER,share_revoked_at TEXT,PRIMARY KEY(user_id,id)) WITHOUT ROWID;
CREATE TABLE annotations(id TEXT,user_id TEXT,book_id TEXT,book_title TEXT,author TEXT,quote TEXT,cfi TEXT,chapter TEXT,color TEXT,note TEXT,created_at TEXT,updated_at TEXT,version INTEGER,deleted_at TEXT,progress REAL,PRIMARY KEY(user_id,id)) WITHOUT ROWID;
CREATE TABLE definitions(id TEXT,user_id TEXT,word TEXT,phonetic TEXT,meaning TEXT,part_of_speech TEXT,book_id TEXT,book_title TEXT,cfi TEXT,context TEXT,source TEXT,created_at TEXT,PRIMARY KEY(user_id,id)) WITHOUT ROWID;
CREATE TABLE book_metrics(user_id TEXT,book_id TEXT,word_count INTEGER,reading_level REAL,language TEXT,method TEXT,updated_at TEXT,PRIMARY KEY(user_id,book_id)) WITHOUT ROWID;
CREATE TABLE biosync_positions(user_id TEXT,book_id TEXT,edition_id TEXT,mode TEXT,cfi TEXT,track_id TEXT,seconds REAL,epub_sha256 TEXT,audio_sha256 TEXT,version INTEGER,updated_at TEXT,PRIMARY KEY(user_id,book_id)) WITHOUT ROWID;
`;
export function seedBatch(lo,hi){
  if(!Number.isInteger(lo)||!Number.isInteger(hi)||lo<1||hi<lo||hi>DOCUMENTS||hi-lo>=2000)throw Error("invalid fixture range");
  const cte="WITH RECURSIVE n(i) AS (SELECT "+lo+" UNION ALL SELECT i+1 FROM n WHERE i<"+hi+") ";
  const ed="'ed_gutenberg_'||i",prd="'prd_gutenberg_'||i";
  return [
    cte+"INSERT INTO products SELECT "+prd+","+ed+",'ebook','active','gutenberg',CAST(i AS TEXT),'p'||i FROM n",
    cte+"INSERT INTO editions SELECT "+ed+",NULL,'Synthetic '||i,'en','available','press',NULL,NULL,NULL,NULL FROM n",
    cte+"INSERT INTO edition_contributors SELECT "+ed+",'author','author',0 FROM n",
    cte+"INSERT INTO edition_categories SELECT "+ed+",'category',0 FROM n",
    cte+"INSERT INTO edition_languages SELECT "+ed+",'en','content' FROM n",
    cte+"INSERT INTO edition_taxonomy_nodes SELECT "+ed+",'node' FROM n",
    cte+"INSERT INTO series_memberships SELECT 'series',"+ed+" FROM n WHERE i%10=0",
    cte+"INSERT INTO catalog_search_documents SELECT "+prd+",CAST(i AS TEXT),'Synthetic '||i,'','Synthetic Author','Synthetic Series','Synthetic Press','','Fiction','fixture','Synthetic description','available',0,'USD',0,0,0,'2026-01-01','2026-01-01',NULL,NULL,1,2,3,4,5,6 FROM n",
  ].map((statement,index)=>statement+(index===6?"":" WHERE 1")+" ON CONFLICT("+[
    "id","id","edition_id,contributor_id,role","edition_id,category_id","edition_id,language_code,kind",
    "edition_id,taxonomy_node_id","series_id,edition_id","product_id",
  ][index]+") DO NOTHING").join(";")+";";
}

/** Check every seeded relation and FTS, not only the document count. */
export async function verifySeed(one){
  for(const table of ["products","editions","edition_contributors","edition_categories","edition_languages","edition_taxonomy_nodes","catalog_search_documents","catalog_search_fts","series_memberships"]){
    const expected=table==="series_memberships"?Math.floor(DOCUMENTS/10):DOCUMENTS;
    if((await one("SELECT COUNT(*) n FROM "+table)).n!==expected)throw Error("qa_seed_count_"+table);
  }
}
