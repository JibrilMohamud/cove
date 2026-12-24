/**
 * Project Gutenberg titles sometimes keep library-catalog (MARC) subfield codes
 * from their source records: "Jane Eyre : $b a drama in five acts" ($b marks
 * the subtitle) or "... ; $c By Wm. C. Taylor." ($c marks the statement of
 * responsibility). Readers should see "Jane Eyre: a drama in five acts".
 *
 * Fixed text replacements only, in this order, so the one-time data migration
 * (drizzle/0099_clean_catalog_title_codes.sql) applies exactly the same rules
 * in SQL. Titles without a code are returned unchanged.
 */
export const SUBTITLE_CODE_REPLACEMENTS: ReadonlyArray<readonly [string, string]> = [
  [", : $b ", ": "],
  [" : $b ", ": "],
  [": $b ", ": "],
  [" $b: ", ": "],
  [" $b ", " "],
];
const RESPONSIBILITY_CODE = " $c ";
const RESPONSIBILITY_TRAILING = " ;/,:";

export function cleanCatalogTitle(title: string): string {
  if (typeof title !== "string" || !title.includes("$")) return title;
  let out = title;
  for (const [code, replacement] of SUBTITLE_CODE_REPLACEMENTS)
    out = out.split(code).join(replacement);
  const responsibility = out.indexOf(RESPONSIBILITY_CODE);
  if (responsibility > 0) {
    out = out.slice(0, responsibility);
    let end = out.length;
    while (end > 0 && RESPONSIBILITY_TRAILING.includes(out[end - 1])) end--;
    out = out.slice(0, end);
  }
  // Spaces only, like SQLite trim(), so code and migration agree exactly.
  return out.replace(/^ +| +$/g, "");
}
