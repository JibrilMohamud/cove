"""Build book profiles and "similar book" lists from the exported public catalog.

Input: books.jsonl from export-book-catalog.mjs (one book per line).
Output (in --out):
  book-profiles.sql   INSERTs for recommendation_book_profiles (migration 0097)
  report.json         evaluation: golden pairs, coverage, author share, model used

Each book is described from several sides, each scored separately:
  text     summary, title, subjects and shelves, embedded by a pre-trained
           multilingual sentence model when available, else a model trained on
           this catalog (TF-IDF + SVD). Report says which.
  subjects catalog subject headings and Gutenberg shelves (IDF-weighted)
  mood     the vibe model's catalog prior (moods, valence, energy, tension)
  era      year written or published (explicit date, summary, author's life)
  form     novel, poetry, drama, short stories, children's, non-fiction kinds
  language same-language books are preferred
Similar-book lists merge editions of one work, cap books by the same author,
and never use popularity, so lesser-known books are not crowded out.
"""
from __future__ import annotations

import argparse
import base64
import json
import math
import os
import re
import sys
import time
from collections import Counter

import numpy as np

MODEL_VERSION = "cove-book-profiles-v1"
NEIGHBORS = 24
CANDIDATES = 200
AUTHOR_CAP = 2
TASTE_DIMS = 64
WEIGHTS = {"text": 0.55, "subjects": 0.2, "mood": 0.1, "era": 0.1, "form": 0.05}
OTHER_LANGUAGE = 0.6
GENERIC_SUBJECT_SHARE = 0.04  # headings on more books than this explain nothing

FICTION_KINDS = [
    ("children", r"juvenile|children's|nursery rhymes|picture books|fairy tales"),
    ("poetry", r"\bpoetry\b|\bpoems\b|\bverse\b|sonnets|ballads"),
    ("drama", r"\bdrama\b|\bplays\b|tragedies|comedies"),
    ("short stories", r"\bshort stories\b|anthologies"),
]
NONFICTION_KINDS = [
    ("biography", r"biography|autobiography|memoirs"),
    ("letters & diaries", r"correspondence|\bletters\b|diaries"),
    ("travel", r"description and travel|voyages and travels|\btravel\b"),
    ("history", r"\bhistory\b|antiquities|civilization"),
    ("science", r"\bscience\b|mathematics|physics|chemistry|biology|astronomy|natural history|botany|zoology"),
    ("philosophy & religion", r"philosophy|religion|theology|ethics|\bbible\b|sermons"),
    ("reference & how-to", r"cooking|cookery|handbooks|manuals|dictionaries|grammar|textbooks"),
    ("essays", r"\bessays\b|criticism|satire"),
]
FICTION_FORMS = {"novel", "short stories", "children", "poetry", "drama"}
FICTIONAL = re.compile(r"fiction|fairy tales|short stories|novels|\bpoetry\b|\bdrama\b|\bplays\b|^fiction")
YEAR_PHRASE = re.compile(
    r"\b(?:written|published|first published|composed|completed|serialized|appeared)"
    r"(?:\s+\w+){0,3}?\s+(?:in|around|circa|c\.)\s+(1[0-9]{3}|20[0-2][0-9])\b",
    re.I,
)
# Gutenberg curation lists say nothing about a book's content.
LIST_SHELF = re.compile(
    r"best books ever|harvard classics|banned books|contemporary reviews|browsing:|movie books|"
    r"reading list|listings|bestsellers|top \d+|bookshelf|category: (?:novels|classics of literature)$",
    re.I,
)
STOP_SUBJECT = re.compile(r"^(fiction|literature|classics|novels|best books ever listings)$", re.I)


def clean_heading(raw: str, keep_case: bool = False) -> list[str]:
    """'Whaling -- Fiction' -> ['whaling']; drops form words, dates and shelf prefixes."""
    out = []
    for part in re.split(r"\s+--\s+", raw.replace("Category:", "").strip()):
        term = re.sub(r"\([^)]*\)", "", part)
        term = re.sub(r",?\s*\d{1,4}(?:\s*-\s*\d{0,4})?\s*(?:b\.c\.|a\.d\.)?\s*$", "", term)
        term = term.strip(" .,;")
        if 3 <= len(term) <= 60 and not STOP_SUBJECT.match(term):
            out.append(term if keep_case else term.lower())
    return out


def subject_terms(book: dict) -> list[str]:
    """Subject headings as content terms; genre shelves as 'shelf:' terms that
    count for similarity but are never quoted as a shared theme."""
    terms = []
    for raw in book.get("subjects", []):
        terms.extend(clean_heading(raw))
    for raw in book.get("shelves", []):
        if not LIST_SHELF.search(raw):
            terms.extend("shelf:" + t for t in clean_heading(raw))
    for path in book.get("taxonomy", []):
        terms.append("taxonomy:" + path)
    return list(dict.fromkeys(terms))


def book_form(book: dict) -> str:
    """Fiction or not first (LCSH puts '-- Fiction' on novels about history,
    science and so on), then the specific kind. Library subject headings are
    trusted first; store categories and shelves only fill in when they are absent."""
    subjects = [h.lower() for h in book.get("subjects", [])]
    other = [h.lower() for h in book.get("taxonomy", [])]
    other += [h.lower() for h in book.get("shelves", []) if not LIST_SHELF.search(h)]
    for headings in (subjects, other):
        if not headings:
            continue
        for form, pattern in FICTION_KINDS:
            if any(re.search(pattern, h) for h in headings):
                return form
        if any(FICTIONAL.search(h) for h in headings):
            return "novel"
        for form, pattern in NONFICTION_KINDS:
            if any(re.search(pattern, h) for h in headings):
                return form
    return "unknown"


def book_year(book: dict) -> tuple[int | None, str]:
    date = book.get("date") or ""
    m = re.match(r"^(-?\d{3,4})", date)
    if m:
        return int(m.group(1)), "date"
    m = YEAR_PHRASE.search(book.get("description", ""))
    if m:
        return int(m.group(1)), "summary"
    lives = [a for a in book.get("authors", []) if a.get("birth") or a.get("death")]
    if lives:
        a = lives[0]
        birth, death = a.get("birth"), a.get("death")
        if birth and death:
            return int(min(death, birth + 45)), "author"
        if death:
            return int(death - 10), "author"
        return int(birth + 40), "author"
    return None, "unknown"


def norm_title(title: str) -> str:
    t = re.split(r"[:;(]|\$b", title.lower())[0]
    return re.sub(r"[^a-z0-9]+", " ", t).strip()


def text_of(book: dict) -> str:
    subjects = "; ".join(book.get("subjects", [])[:20] + book.get("shelves", [])[:10])
    return f"{book['title']}. {book.get('description', '')} {subjects}".strip()


def unit(m: np.ndarray) -> np.ndarray:
    n = np.linalg.norm(m, axis=1, keepdims=True)
    n[n == 0] = 1
    return (m / n).astype(np.float32)


def corpus_embeddings(texts: list[str], dims: int = 256) -> np.ndarray:
    from sklearn.decomposition import TruncatedSVD
    from sklearn.feature_extraction.text import TfidfVectorizer

    min_df = 2 if len(texts) > 50 else 1
    vec = TfidfVectorizer(
        sublinear_tf=True, min_df=min_df, max_df=0.5, ngram_range=(1, 2), max_features=300_000,
        token_pattern=r"(?u)\b[^\W\d_]{2,}\b", stop_words="english",
    )
    x = vec.fit_transform(texts)
    k = max(2, min(dims, x.shape[1] - 1, x.shape[0] - 1))
    return unit(TruncatedSVD(n_components=k, random_state=7).fit_transform(x))


def neural_embeddings(texts: list[str], model_name: str) -> np.ndarray:
    from sentence_transformers import SentenceTransformer

    model = SentenceTransformer(model_name, device="cpu")
    model.max_seq_length = 256
    prefix = "passage: " if "e5" in model_name else ""
    return unit(model.encode([prefix + t for t in texts], batch_size=64, show_progress_bar=False,
                             convert_to_numpy=True, normalize_embeddings=True))


def subject_matrix(terms: list[list[str]]) -> tuple[np.ndarray, dict]:
    from sklearn.decomposition import TruncatedSVD
    from sklearn.feature_extraction.text import TfidfVectorizer

    df = Counter(t for ts in terms for t in set(ts))
    limit = max(5, GENERIC_SUBJECT_SHARE * len(terms))
    idf = {t: math.log(len(terms) / c) for t, c in df.items() if c <= limit}
    docs = [[t for t in ts if t in idf] for ts in terms]
    if not any(docs):
        return np.zeros((len(terms), 1), np.float32), idf
    vec = TfidfVectorizer(analyzer=lambda d: d, sublinear_tf=True)
    x = vec.fit_transform(docs)
    k = max(1, min(128, x.shape[1] - 1, x.shape[0] - 1))
    if k < 2:
        return unit(x.toarray().astype(np.float32)), idf
    return unit(TruncatedSVD(n_components=k, random_state=7).fit_transform(x)), idf


def mood_matrix(books: list[dict]) -> tuple[np.ndarray, np.ndarray]:
    keys = sorted({k for b in books for k in (b.get("mood") or {})})
    if not keys:
        return np.zeros((len(books), 1), np.float32), np.zeros(len(books), bool)
    m = np.array([[float((b.get("mood") or {}).get(k, np.nan)) for k in keys] for b in books], np.float32)
    known = ~np.isnan(m).all(axis=1)
    m = np.nan_to_num(m - np.nanmean(m, axis=0))
    return unit(m), known


def top_candidates(e: np.ndarray, k: int, block: int = 512) -> np.ndarray:
    n = e.shape[0]
    k = min(k, n - 1)
    out = np.zeros((n, k), np.int64)
    for start in range(0, n, block):
        sims = e[start:start + block] @ e.T
        rows = np.arange(sims.shape[0])
        sims[rows, start + rows] = -np.inf
        part = np.argpartition(-sims, k - 1, axis=1)[:, :k]
        order = np.argsort(-np.take_along_axis(sims, part, axis=1), axis=1)
        out[start:start + block] = np.take_along_axis(part, order, axis=1)
    return out


def build(books: list[dict], model_name: str | None, log=print) -> dict:
    t0 = time.time()
    n = len(books)
    texts = [text_of(b) for b in books]
    corpus = corpus_embeddings(texts)
    used = "corpus-lsa"
    text = corpus
    if model_name:
        try:
            neural = neural_embeddings(texts, model_name)
            # The pre-trained model carries meaning; the catalog model keeps
            # specific names and places the general model blurs together.
            text = unit(np.hstack([neural * math.sqrt(0.75), corpus * math.sqrt(0.25)]))
            used = model_name + "+corpus-lsa"
        except Exception as error:  # report, never silently claim the better model
            log(f"pre-trained model unavailable ({type(error).__name__}: {error}); using catalog model only")
    log(f"text embeddings: {used} in {time.time() - t0:.0f}s")

    terms = [subject_terms(b) for b in books]
    subj, idf = subject_matrix(terms)
    mood, mood_known = mood_matrix(books)
    years = np.array([y if y is not None else np.nan for y, _ in (book_year(b) for b in books)], np.float32)
    forms = [book_form(b) for b in books]
    form_id = np.array([hash(f) for f in forms])
    langs = np.array([hash((b.get("language") or "")[:2].lower()) for b in books])

    cands = top_candidates(text, CANDIDATES)
    log(f"candidates in {time.time() - t0:.0f}s")
    score = np.zeros(cands.shape, np.float32)
    for start in range(0, n, 2048):
        rows = np.arange(start, min(n, start + 2048))
        c = cands[rows]
        t = np.einsum("id,ikd->ik", text[rows], text[c])
        s = np.einsum("id,ikd->ik", subj[rows], subj[c])
        mo = np.where(mood_known[rows][:, None] & mood_known[c],
                      (np.einsum("id,ikd->ik", mood[rows], mood[c]) + 1) / 2, 0.5)
        dy = np.abs(years[rows][:, None] - years[c])
        era = np.where(np.isnan(dy), 0.5, np.exp(-np.nan_to_num(dy) / 30.0))
        form = (form_id[rows][:, None] == form_id[c]).astype(np.float32)
        total = (WEIGHTS["text"] * t + WEIGHTS["subjects"] * np.clip(s, 0, 1) + WEIGHTS["mood"] * mo
                 + WEIGHTS["era"] * era + WEIGHTS["form"] * form)
        score[rows] = total * np.where(langs[rows][:, None] == langs[c], 1.0, OTHER_LANGUAGE)

    neighbors: list[list[tuple[int, float]]] = []
    for i in range(n):
        order = np.argsort(-score[i])
        seen_works = {books[i].get("work") or books[i]["id"]}
        seen_titles = {(norm_title(books[i]["title"]), tuple(books[i].get("authorIds", [])[:1]))}
        per_author: Counter = Counter()
        chosen = []
        for j in order:
            nb = books[cands[i, j]]
            work = nb.get("work") or nb["id"]
            title = (norm_title(nb["title"]), tuple(nb.get("authorIds", [])[:1]))
            if work in seen_works or title in seen_titles:
                continue
            authors = nb.get("authorIds", [])[:1]
            if authors and per_author[authors[0]] >= AUTHOR_CAP:
                continue
            seen_works.add(work)
            seen_titles.add(title)
            if authors:
                per_author[authors[0]] += 1
            chosen.append((int(cands[i, j]), float(score[i, j])))
            if len(chosen) >= NEIGHBORS:
                break
        neighbors.append(chosen)
    log(f"neighbours in {time.time() - t0:.0f}s")

    # Compact taste vector for reader profiles (later phases): PCA to 64 dims, int8.
    centered = text - text.mean(axis=0)
    _, _, vt = np.linalg.svd(centered[: min(n, 20000)], full_matrices=False)
    taste = unit(centered @ vt[: min(TASTE_DIMS, vt.shape[0])].T)
    taste_q = np.clip(np.round(taste * 127), -127, 127).astype(np.int8)

    mood_keys = sorted({k for b in books for k in (b.get("mood") or {}) if k.startswith("mood:")})
    mood_mean = {k: float(np.mean([(b.get("mood") or {}).get(k, 0.0) for b in books])) for k in mood_keys}
    profiles = []
    for i, b in enumerate(books):
        year, year_source = book_year(b)
        display = {}
        for raw in b.get("subjects", []):
            for shown in clean_heading(raw, keep_case=True):
                display.setdefault(shown.lower(), shown)
        ranked_terms = sorted((t for t in terms[i] if t in idf and t in display),
                              key=lambda t: -idf[t])[:8]
        ranked_terms = [display[t] for t in ranked_terms]
        # Moods this book stands out on, not the ones every book scores high.
        mood_top = sorted(((k[5:], v - mood_mean[k]) for k, v in (b.get("mood") or {}).items()
                           if k.startswith("mood:") and v >= 0.5 and v - mood_mean[k] >= 0.1),
                          key=lambda kv: -kv[1])
        profiles.append({
            "id": b["id"],
            "neighbors": [[books[j]["id"], round(s, 4)] for j, s in neighbors[i]],
            "facets": {
                "y": year, "ys": year_source, "f": forms[i],
                "m": [k for k, _ in mood_top[:2]],
                "s": ranked_terms, "l": (b.get("language") or "")[:2].lower(),
            },
            "vector": base64.b64encode(taste_q[i].tobytes()).decode(),
        })
    return {"profiles": profiles, "model": used, "seconds": round(time.time() - t0, 1)}


GOLDEN = json.load(open(os.path.join(os.path.dirname(__file__), "golden-similar-books.json")))


def evaluate(books: list[dict], profiles: list[dict]) -> dict:
    index = {b["ext"]: b["id"] for b in books}
    by_id = {p["id"]: p for p in profiles}
    meta = {b["id"]: b for b in books}
    golden = []
    for case in GOLDEN["cases"]:
        anchor = index.get(str(case["anchor"]))
        expected = [index[str(e)] for e in case["similar"] if str(e) in index]
        if not anchor or not expected:
            continue
        got = [nb for nb, _ in by_id[anchor]["neighbors"]]
        hits = [e for e in expected if e in got]
        golden.append({"anchor": meta[anchor]["title"][:60], "expected": len(expected), "hits": len(hits),
                       "ok": len(hits) >= min(case.get("min", 1), len(expected))})
    appear = Counter(nb for p in profiles for nb, _ in p["neighbors"])
    authors = {b["id"]: tuple(b.get("authorIds", [])[:1]) for b in books}
    same_author = [
        sum(1 for nb, _ in p["neighbors"][:10] if authors[nb] and authors[nb] == authors[p["id"]]) / max(1, len(p["neighbors"][:10]))
        for p in profiles if p["neighbors"]
    ]
    form = {b["id"]: book_form(b) for b in books}
    fiction_agree = [
        sum(1 for nb, _ in p["neighbors"][:10] if (form[nb] in FICTION_FORMS) == (form[p["id"]] in FICTION_FORMS))
        / max(1, len(p["neighbors"][:10]))
        for p in profiles if p["neighbors"] and form[p["id"]] != "unknown"
    ]
    downloads = np.array([b.get("downloads", 0) for b in books], float)
    pct = {b["id"]: float((downloads < b.get("downloads", 0)).mean()) for b in books}
    neighbor_pop = [pct[nb] for p in profiles for nb, _ in p["neighbors"][:10]]
    return {
        "books": len(books),
        "golden": {"cases": len(golden), "passed": sum(g["ok"] for g in golden), "detail": golden},
        "coverage": round(len(appear) / max(1, len(books)), 4),
        "sameAuthorShareTop10": round(float(np.mean(same_author)) if same_author else 0, 4),
        "fictionAgreementTop10": round(float(np.mean(fiction_agree)) if fiction_agree else 0, 4),
        "neighborPopularityPercentile": round(float(np.mean(neighbor_pop)) if neighbor_pop else 0, 4),
        "catalogPopularityPercentile": 0.5,
        "yearKnown": round(sum(p["facets"]["y"] is not None for p in profiles) / max(1, len(profiles)), 4),
        "formKnown": round(sum(p["facets"]["f"] != "unknown" for p in profiles) / max(1, len(profiles)), 4),
    }


def sql_text(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def write_sql(path: str, profiles: list[dict], at: str) -> None:
    with open(path, "w", encoding="utf-8") as out:
        for p in profiles:
            out.write(
                "INSERT OR REPLACE INTO recommendation_book_profiles"
                "(product_id,model_version,neighbors_json,facets_json,vector,updated_at) VALUES("
                + ",".join([
                    sql_text(p["id"]), sql_text(MODEL_VERSION),
                    sql_text(json.dumps(p["neighbors"], separators=(",", ":"))),
                    sql_text(json.dumps(p["facets"], separators=(",", ":"), ensure_ascii=False)),
                    sql_text(p["vector"]), sql_text(at),
                ]) + ");\n"
            )


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("books")
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", default=os.environ.get("COVE_BOOK_TEXT_MODEL"))
    ap.add_argument("--require-model", action="store_true",
                    help="fail instead of falling back to the catalog-only model")
    ap.add_argument("--min-golden", type=float, default=0.0,
                    help="fail unless this share of golden cases pass")
    args = ap.parse_args()
    books = [json.loads(line) for line in open(args.books, encoding="utf-8") if line.strip()]
    if len(books) < 3:
        print("too few books", file=sys.stderr)
        return 2
    result = build(books, args.model)
    if args.require_model and "+" not in result["model"]:
        print("pre-trained text model required but unavailable", file=sys.stderr)
        return 3
    report = evaluate(books, result["profiles"])
    report.update({"model": result["model"], "modelVersion": MODEL_VERSION, "seconds": result["seconds"],
                   "weights": WEIGHTS, "neighbors": NEIGHBORS, "authorCap": AUTHOR_CAP})
    os.makedirs(args.out, exist_ok=True)
    at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    write_sql(os.path.join(args.out, "book-profiles.sql"), result["profiles"], at)
    with open(os.path.join(args.out, "report.json"), "w") as f:
        json.dump(report, f, indent=2)
    print(json.dumps({k: v for k, v in report.items() if k != "golden"} | {
        "golden": f"{report['golden']['passed']}/{report['golden']['cases']}"}, indent=2))
    cases = report["golden"]["cases"]
    if cases and report["golden"]["passed"] / cases < args.min_golden:
        print(f"golden pass rate below {args.min_golden}", file=sys.stderr)
        return 4
    return 0


if __name__ == "__main__":
    sys.exit(main())
