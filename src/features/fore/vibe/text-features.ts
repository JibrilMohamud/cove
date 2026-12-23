/**
 * Deterministic text measurements for literary vibe. The SAME code runs in the
 * reader (on the visible chapter, so no text leaves the device), on the server
 * and in training. Every value is a rate, so a page and a chapter compare.
 */
import { LEXICON, LEXICON_VERSION, categoriesOf } from "./lexicon";

export const TEXT_FEATURES_VERSION = `cove-vibe-text-v1+${LEXICON_VERSION}`;

const STYLE = [
  ["sentenceWords", 60],
  ["sentenceSpread", 2],
  ["shortSentences", 1],
  ["longSentences", 1],
  ["exclamations", 1],
  ["questions", 1],
  ["dialogue", 1],
  ["dashes", 5],
  ["ellipses", 1],
  ["wordLength", 10],
  ["lexicalVariety", 1],
  ["commas", 0.3],
  ["firstPerson", 15],
  ["secondPerson", 10],
  ["numbers", 10],
  ["properNames", 30],
] as const;

/** Names and encoding ceilings, in order. Lexicon rates are per 1,000 words. */
export const FEATURE_NAMES: string[] = [
  ...STYLE.map(([name]) => name),
  ...LEXICON.map((c) => "lex_" + c.id),
];
export const FEATURE_MAX: number[] = [...STYLE.map(([, max]) => max), ...LEXICON.map(() => 200)];
export const STYLE_COUNT = STYLE.length;

export type TextMeasure = { words: number; features: number[] };

const WORD = /\p{L}+(?:['’]\p{L}+)*/gu;
const FIRST = new Set(["i", "me", "my", "mine", "myself", "we", "us", "our", "ours"]);
const SECOND = new Set(["you", "your", "yours", "yourself", "thou", "thee", "thy", "thine"]);

/** Collapse whitespace the way the literary extractor does. */
export function normalizeText(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

function sentences(text: string) {
  return text
    .split(/(?<=[.!?…])["'”’)\]]*\s+(?=["'“‘([]*[\p{Lu}\p{N}])/u)
    .map((s) => s.trim())
    .filter((s) => /\p{L}/u.test(s));
}

export function measureText(raw: string): TextMeasure {
  const text = normalizeText(raw);
  const tokens = text.match(WORD) ?? [];
  const words = tokens.length;
  const features = Array<number>(FEATURE_NAMES.length).fill(0);
  if (words < 20) return { words, features };
  const parts = sentences(text);
  const lengths = parts.map((s) => (s.match(WORD) ?? []).length).filter((n) => n > 0);
  const count = Math.max(1, lengths.length);
  const mean = lengths.reduce((a, b) => a + b, 0) / count;
  const spread = Math.sqrt(lengths.reduce((a, n) => a + (n - mean) ** 2, 0) / count) / (mean || 1);
  // Words inside double-quote (or guillemet) spans: a dialogue share.
  let inside = false,
    quoted = 0;
  for (const piece of text.split(/(["“”«»])/)) {
    if (/^["“”«»]$/.test(piece)) {
      inside =
        piece === "“" || piece === "«" ? true : piece === "”" || piece === "»" ? false : !inside;
      continue;
    }
    if (inside) quoted += (piece.match(WORD) ?? []).length;
  }
  let first = 0,
    second = 0,
    letters = 0,
    proper = 0;
  const lexicon = Array<number>(LEXICON.length).fill(0);
  const variety = new Set<string>();
  let previousEnded = true;
  const rawTokens = text.split(" ");
  for (const token of rawTokens) {
    const word = token.match(WORD)?.[0];
    if (word) {
      // Capitalized words that do not begin a sentence: a proper-name density.
      if (!previousEnded && /^\p{Lu}\p{Ll}/u.test(word) && word !== "I") proper++;
    }
    previousEnded = /[.!?…]["'”’)\]]*$/.test(token);
  }
  tokens.forEach((token, index) => {
    const word = token.toLowerCase().replace(/’/g, "'");
    letters += word.length;
    if (index < 2000) variety.add(word);
    if (FIRST.has(word)) first++;
    else if (SECOND.has(word)) second++;
    for (const category of categoriesOf(word)) lexicon[category]++;
  });
  const per = (n: number, unit: number) => (n * unit) / words;
  const style = [
    mean,
    spread,
    lengths.filter((n) => n <= 6).length / count,
    lengths.filter((n) => n >= 35).length / count,
    (text.match(/!/g) ?? []).length / count,
    (text.match(/\?/g) ?? []).length / count,
    quoted / words,
    per((text.match(/—|--|–/g) ?? []).length, 100),
    (text.match(/…|\.\s?\.\s?\./g) ?? []).length / count,
    letters / words,
    variety.size / Math.min(words, 2000),
    (text.match(/,/g) ?? []).length / words,
    per(first, 100),
    per(second, 100),
    per((text.match(/\d+/g) ?? []).length, 100),
    per(proper, 100),
  ];
  style.forEach((v, i) => (features[i] = v));
  lexicon.forEach((n, i) => (features[STYLE_COUNT + i] = per(n, 1000)));
  return { words, features: features.map((v, i) => Math.max(0, Math.min(FEATURE_MAX[i], v))) };
}

/** Word-weighted mean of several measures (e.g. a book's excerpts). */
export function meanMeasure(measures: TextMeasure[]): TextMeasure {
  const usable = measures.filter((m) => m.words >= 20);
  const words = usable.reduce((n, m) => n + m.words, 0);
  if (!words) return { words: 0, features: Array(FEATURE_NAMES.length).fill(0) };
  return {
    words,
    features: FEATURE_NAMES.map(
      (_, i) => usable.reduce((n, m) => n + m.features[i] * m.words, 0) / words,
    ),
  };
}

/**
 * Split a chapter into consecutive passages of about `targetWords`, cut at
 * sentence ends, never more than `maxSegments` (long chapters get longer
 * passages). Roughly two printed pages per passage at the default.
 */
export function segmentText(raw: string, targetWords = 600, maxSegments = 16) {
  const text = normalizeText(raw);
  const total = (text.match(WORD) ?? []).length;
  if (!total) return [];
  const per = Math.max(targetWords, Math.ceil(total / maxSegments));
  const out: string[] = [];
  let current: string[] = [],
    n = 0;
  for (const sentence of sentences(text)) {
    current.push(sentence);
    n += (sentence.match(WORD) ?? []).length;
    if (n >= per) {
      out.push(current.join(" "));
      current = [];
      n = 0;
    }
  }
  if (current.length) {
    // A short tail joins the previous passage instead of standing alone.
    if (out.length && n < per / 3) out[out.length - 1] += " " + current.join(" ");
    else out.push(current.join(" "));
  }
  return out.slice(0, maxSegments);
}

/* Compact, versioned encoding for a GET parameter: per passage, a uint16
   word count and one byte per feature on a square-root scale. */
const ENCODING_VERSION = 1;
const toBase64Url = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromBase64Url = (value: string) => {
  const s = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
export const MAX_ENCODED_SEGMENTS = 16;

export function encodeMeasures(measures: TextMeasure[]) {
  const list = measures.slice(0, MAX_ENCODED_SEGMENTS);
  const width = 2 + FEATURE_NAMES.length;
  const bytes = new Uint8Array(2 + list.length * width);
  bytes[0] = ENCODING_VERSION;
  bytes[1] = FEATURE_NAMES.length;
  list.forEach((m, s) => {
    const o = 2 + s * width;
    const words = Math.min(65535, Math.max(0, Math.round(m.words)));
    bytes[o] = words >> 8;
    bytes[o + 1] = words & 255;
    m.features.forEach((v, i) => {
      bytes[o + 2 + i] = Math.round(255 * Math.sqrt(Math.max(0, Math.min(1, v / FEATURE_MAX[i]))));
    });
  });
  return toBase64Url(bytes);
}

/** Strict decode; anything malformed is ignored by the caller (null). */
export function decodeMeasures(value: string | null): TextMeasure[] | null {
  if (!value || value.length > 2000 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  let bytes: Uint8Array;
  try {
    bytes = fromBase64Url(value);
  } catch {
    return null;
  }
  const width = 2 + FEATURE_NAMES.length;
  if (bytes[0] !== ENCODING_VERSION || bytes[1] !== FEATURE_NAMES.length) return null;
  if ((bytes.length - 2) % width !== 0) return null;
  const count = (bytes.length - 2) / width;
  if (count < 1 || count > MAX_ENCODED_SEGMENTS) return null;
  return Array.from({ length: count }, (_, s) => {
    const o = 2 + s * width;
    return {
      words: (bytes[o] << 8) | bytes[o + 1],
      features: FEATURE_NAMES.map((_, i) => (bytes[o + 2 + i] / 255) ** 2 * FEATURE_MAX[i]),
    };
  });
}
