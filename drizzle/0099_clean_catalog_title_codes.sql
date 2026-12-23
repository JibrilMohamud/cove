-- Remove leftover library-catalog (MARC) subfield codes from book titles:
-- "Jane Eyre : $b a drama in five acts" -> "Jane Eyre: a drama in five acts".
-- About 4,800 Project Gutenberg titles carry "$b" (subtitle) and two carry
-- "$c" (statement of responsibility, dropped with its separator).
--
-- The rules are exactly those of src/features/fore/catalog-title.ts
-- (cleanCatalogTitle), which now cleans titles at ingestion;
-- scripts/check-catalog-title-cleanup.mjs runs this file and that function on
-- the same titles and requires identical results. Only rows whose title
-- actually changes are written, so the search and catalog-revision triggers
-- fire once per corrected book and never for an unchanged one. Rerunning it
-- is a no-op.

UPDATE gutenberg_source_cache SET title=CASE WHEN instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')>1
    THEN trim(rtrim(substr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),1,instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')-1),' ;/,:'),' ')
    ELSE trim(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' ') END
WHERE title GLOB '*$[bc]*' AND title<>CASE WHEN instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')>1
    THEN trim(rtrim(substr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),1,instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')-1),' ;/,:'),' ')
    ELSE trim(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' ') END;

UPDATE works SET title=CASE WHEN instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')>1
    THEN trim(rtrim(substr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),1,instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')-1),' ;/,:'),' ')
    ELSE trim(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' ') END
WHERE title GLOB '*$[bc]*' AND title<>CASE WHEN instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')>1
    THEN trim(rtrim(substr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),1,instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')-1),' ;/,:'),' ')
    ELSE trim(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' ') END;

UPDATE editions SET title=CASE WHEN instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')>1
    THEN trim(rtrim(substr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),1,instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')-1),' ;/,:'),' ')
    ELSE trim(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' ') END
WHERE title GLOB '*$[bc]*' AND title<>CASE WHEN instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')>1
    THEN trim(rtrim(substr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),1,instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')-1),' ;/,:'),' ')
    ELSE trim(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' ') END;

UPDATE catalog_search_documents SET title=CASE WHEN instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')>1
    THEN trim(rtrim(substr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),1,instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')-1),' ;/,:'),' ')
    ELSE trim(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' ') END
WHERE title GLOB '*$[bc]*' AND title<>CASE WHEN instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')>1
    THEN trim(rtrim(substr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),1,instr(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' $c ')-1),' ;/,:'),' ')
    ELSE trim(replace(replace(replace(replace(replace(title,', : $b ',': '),' : $b ',': '),': $b ',': '),' $b: ',': '),' $b ',' '),' ') END;
