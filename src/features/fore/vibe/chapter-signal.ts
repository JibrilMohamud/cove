/**
 * On-device chapter measurement for the reader's soundtrack.
 *
 * The chapter's text never leaves the device: it is split into passages and
 * reduced to Cove's fixed numeric measurements, which are encoded compactly
 * and sent with the playlist request. Computed once per rendered chapter.
 */
import { encodeMeasures, measureText, segmentText } from "./text-features";

const cache = new WeakMap<Document, string | null>();
let last: Document | null = null;

/** English only: the measurements rely on Cove's English word list. */
function english(doc: Document) {
  const lang = (doc.documentElement.lang || "").trim();
  return !lang || /^en\b/i.test(lang);
}

/**
 * The encoded passage measurements of the chapter document, null when there is
 * nothing usable, or undefined when this document was already reported.
 */
export function chapterSignal(_spine: number, doc: Document | null | undefined) {
  if (!doc?.body) return undefined;
  if (doc === last) return undefined;
  last = doc;
  if (cache.has(doc)) return cache.get(doc) ?? null;
  let value: string | null = null;
  try {
    if (english(doc)) {
      const measures = segmentText(doc.body.textContent || "")
        .map(measureText)
        .filter((m) => m.words >= 60);
      value = measures.length ? encodeMeasures(measures) : null;
    }
  } catch {
    value = null;
  }
  cache.set(doc, value);
  return value;
}
