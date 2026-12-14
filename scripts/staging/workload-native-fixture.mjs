/* eslint-disable prettier/prettier -- Closed synthetic fixture, no customer data. */
export const DOCUMENTS=82247;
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
CREATE TABLE reading_states(user_id TEXT,product_id TEXT,external_book_id TEXT,in_library INTEGER,status TEXT,progress REAL,cfi TEXT,legacy_shelves_json TEXT,review_migrated INTEGER,updated_at TEXT,version INTEGER,PRIMARY KEY(user_id,product_id));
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
  ].join(";")+";";
}
