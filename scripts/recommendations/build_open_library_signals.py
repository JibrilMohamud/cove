"""Open Library (CC0) reader signals for Cove's catalog.

Input: the catalog export (export-book-catalog.mjs, one JSON book per line) and
Open Library's public data dumps (https://openlibrary.org/developers/dumps):
lists, redirects, editions, works, authors, ratings, reading-log. Each dump is a
local file (.gz or plain) or an https URL, streamed and never stored.

Output: book-signals.sql (recommendation_book_signals rows) and report.json.

What the dumps can and cannot say:
- ratings and reading-log rows carry no reader identifier, so they only give
  per-book counts (how many shelved it, its rating);
- public lists belong to one account each, so "people who listed X also listed
  Y" is the reader-to-reader signal. A pair is kept only when at least
  MIN_OWNERS different accounts listed both (the same floor as Cove's own
  co-reads). Account names are hashed with a per-run random salt in memory and
  never written anywhere.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
import os
import re
import secrets
import subprocess
import sys
import time
import unicodedata
from collections import defaultdict
from datetime import datetime, timezone

import numpy as np

SOURCE_VERSION = "open-library-v1"
MIN_OWNERS = 3
MAX_OWNER_BOOKS = 150  # bulk collections say little about any one pair
NEIGHBORS = 30
SHRINK = 5.0  # co-list score shrinkage toward zero for small counts
RATING_PRIOR_WEIGHT = 15.0
HOLDOUT_SHARE = 0.2
SHELVES = {"Want to Read": "want", "Currently Reading": "reading", "Already Read": "read"}
DUMP_NAMES = ["lists", "redirects", "editions", "works", "authors", "ratings", "reading-log"]


def log(*args):
    print(f"[{datetime.now(timezone.utc).strftime('%H:%M:%S')}]", *args, file=sys.stderr, flush=True)


# ---------------------------------------------------------------- normalising
ARTICLE = re.compile(r"^(the|a|an|le|la|les|l|el|il|lo|der|die|das|den)\s+")


def norm_title(title: str) -> str:
    """'Frankenstein; or, the Modern Prometheus' -> 'frankenstein'."""
    t = unicodedata.normalize("NFKD", str(title or "")).encode("ascii", "ignore").decode().lower()
    t = re.split(r"[:;(\[]| -- | — |, or,? ", t)[0]
    t = re.sub(r"&", " and ", t)
    t = re.sub(r"[^a-z0-9 ]+", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    return ARTICLE.sub("", t)


def surname(name: str) -> str:
    """'Shelley, Mary Wollstonecraft' and 'Mary Shelley' -> 'shelley'."""
    n = unicodedata.normalize("NFKD", str(name or "")).encode("ascii", "ignore").decode().lower()
    n = re.sub(r"\(.*?\)|\d{3,4}\s*-?\s*\d{0,4}", " ", n)
    if "," in n:
        n = n.split(",")[0]
    else:
        parts = [p for p in re.split(r"\s+", re.sub(r"[^a-z ]+", " ", n)) if p and p not in {"jr", "sr", "ii", "iii"}]
        n = parts[-1] if parts else ""
    return re.sub(r"[^a-z]+", "", n)


# ---------------------------------------------------------------- dump input
def open_dump(source: str):
    """Yield raw lines (bytes) from a file or an https URL, streamed."""
    if re.match(r"^https://", source):
        curl = subprocess.Popen(
            ["curl", "-sSfL", "--retry", "5", "--retry-delay", "10", "--connect-timeout", "30", source],
            stdout=subprocess.PIPE,
        )
        unzip = subprocess.Popen(["gzip", "-dc"], stdin=curl.stdout, stdout=subprocess.PIPE, bufsize=1 << 20)
        curl.stdout.close()
        yield from unzip.stdout
        if unzip.wait() != 0 or curl.wait() != 0:
            raise RuntimeError(f"download failed: {source}")
        return
    opener = gzip.open if source.endswith(".gz") else open
    with opener(source, "rb") as handle:
        yield from handle


def dump_records(source: str, prefilter=None, progress: str = ""):
    """Typed dumps: type, key, revision, last_modified, json."""
    started = time.time()
    for i, line in enumerate(open_dump(source)):
        if progress and i and i % 5_000_000 == 0:
            log(f"{progress}: {i:,} lines, {time.time() - started:.0f}s")
        if prefilter is not None and not prefilter(line):
            continue
        parts = line.rstrip(b"\n").split(b"\t", 4)
        if len(parts) != 5:
            continue
        try:
            yield parts[1].decode(), json.loads(parts[4])
        except (ValueError, UnicodeDecodeError):
            continue


def table_rows(source: str, progress: str = ""):
    """Ratings and reading-log: tab-separated columns."""
    for i, line in enumerate(open_dump(source)):
        if progress and i and i % 5_000_000 == 0:
            log(f"{progress}: {i:,} lines")
        yield line.rstrip(b"\n").decode("utf-8", "replace").split("\t")


def line_key(line: bytes) -> str:
    parts = line.split(b"\t", 2)
    return parts[1].decode("ascii", "ignore") if len(parts) > 2 else ""


def seed_key(seed) -> str | None:
    key = seed.get("key") if isinstance(seed, dict) else seed
    if isinstance(key, str) and (key.startswith("/works/") or key.startswith("/books/")):
        return key
    return None


def ref_key(value) -> str | None:
    if isinstance(value, dict):
        value = value.get("key")
    return value if isinstance(value, str) else None


# ---------------------------------------------------------------- pipeline
class Signals:
    def __init__(self, books: list[dict], log_fn=log):
        self.log = log_fn
        self.books = books
        self.by_ext = defaultdict(list)
        self.by_title = defaultdict(list)
        for i, b in enumerate(books):
            if str(b.get("id", "")).startswith("prd_gutenberg_") and b.get("ext"):
                self.by_ext[str(b["ext"])].append(i)
            t = norm_title(b.get("title", ""))
            if t:
                self.by_title[t].append(i)
        self.surnames = [{surname(a.get("name", "")) for a in b.get("authors", [])} - {""} for b in books]
        self.salt = secrets.token_bytes(16)
        self.owner_seeds: dict[int, set[str]] = defaultdict(set)
        self.redirect: dict[str, str] = {}
        self.edition_work: dict[str, str] = {}
        self.work_books: dict[str, set[int]] = defaultdict(set)
        self.match_kind = {"gutenberg-id": 0, "title-author": 0}
        self.stats = {}

    # 1. public lists: per hashed owner, the works/editions they listed
    def read_lists(self, source):
        lists = 0
        for key, data in dump_records(source, progress="lists"):
            parts = key.split("/")
            if len(parts) < 3 or parts[1] != "people":
                continue
            seeds = {s for s in (seed_key(x) for x in data.get("seeds") or []) if s}
            if not seeds:
                continue
            owner = int.from_bytes(hashlib.blake2b(parts[2].encode(), key=self.salt, digest_size=8).digest(), "big")
            self.owner_seeds[owner] |= seeds
            lists += 1
        self.stats["lists"] = lists
        self.stats["listOwners"] = len(self.owner_seeds)
        self.log(f"lists: {lists:,} lists from {len(self.owner_seeds):,} accounts")

    def needed_editions(self):
        return {s for seeds in self.owner_seeds.values() for s in seeds if s.startswith("/books/")}

    # 2. merged records
    def read_redirects(self, source):
        editions = self.needed_editions()
        for key, data in dump_records(source, prefilter=lambda l: b"/works/" in l or b"/books/" in l,
                                      progress="redirects"):
            loc = data.get("location")
            if not isinstance(loc, str):
                continue
            if key.startswith("/works/") or key in editions:
                self.redirect[key] = loc
        self.log(f"redirects: {len(self.redirect):,} kept")

    def canonical(self, key: str) -> str:
        seen = 0
        while key in self.redirect and seen < 8:
            key, seen = self.redirect[key], seen + 1
        return key

    # 3. editions: Gutenberg ids, and the works of listed editions
    def read_editions(self, source):
        editions = {self.canonical(k) for k in self.needed_editions()}
        for key, data in dump_records(
            source,
            prefilter=lambda l: b"project_gutenberg" in l or line_key(l) in editions,
            progress="editions",
        ):
            works = [self.canonical(w) for w in (ref_key(x) for x in data.get("works") or []) if w]
            if not works:
                continue
            if key in editions:
                self.edition_work[key] = works[0]
            for raw in (data.get("identifiers") or {}).get("project_gutenberg") or []:
                digits = re.sub(r"\D", "", str(raw))
                for i in self.by_ext.get(digits.lstrip("0") or "0", []):
                    for w in works:
                        if i not in self.work_books[w]:
                            self.work_books[w].add(i)
                            self.match_kind["gutenberg-id"] += 1
        self.log(f"editions: {self.match_kind['gutenberg-id']:,} Gutenberg matches")

    # 4-5. works with the same title, confirmed by author surname
    def read_works_and_authors(self, works_source, authors_source):
        title_regex = re.compile(rb'"title":\s*"((?:[^"\\]|\\.)*)"')
        candidates: list[tuple[str, list[int], list[str]]] = []
        for line in open_dump(works_source):
            found = title_regex.search(line)
            if not found:
                continue
            try:
                title = json.loads(b'"' + found.group(1) + b'"')
            except ValueError:
                continue
            hits = self.by_title.get(norm_title(title))
            if not hits:
                continue
            parts = line.rstrip(b"\n").split(b"\t", 4)
            if len(parts) != 5:
                continue
            try:
                data = json.loads(parts[4])
            except ValueError:
                continue
            authors = [ref_key((a or {}).get("author")) for a in data.get("authors") or [] if isinstance(a, dict)]
            candidates.append((parts[1].decode(), hits, [a for a in authors if a]))
        needed = {a for _, _, authors in candidates for a in authors}
        names: dict[str, str] = {}
        for key, data in dump_records(
            authors_source,
            prefilter=lambda l: line_key(l) in needed,
            progress="authors",
        ):
            names[key] = data.get("name") or data.get("personal_name") or ""
        for work, hits, authors in candidates:
            work = self.canonical(work)
            ol_surnames = {surname(names.get(a, "")) for a in authors} - {""}
            for i in hits:
                if self.surnames[i] and ol_surnames & self.surnames[i] and i not in self.work_books[work]:
                    self.work_books[work].add(i)
                    self.match_kind["title-author"] += 1
        self.log(f"works: {len(candidates):,} same-title works, {self.match_kind['title-author']:,} confirmed by author")

    # 6. per-book counts (rows carry no reader identifier)
    def read_counts(self, ratings_source, reading_log_source):
        n = len(self.books)
        self.shelf = {k: np.zeros(n, dtype=np.int64) for k in ("want", "reading", "read")}
        self.rating_sum = np.zeros(n)
        self.rating_count = np.zeros(n, dtype=np.int64)
        total_sum = total_count = 0.0
        for row in table_rows(ratings_source, progress="ratings"):
            if len(row) < 3:
                continue
            try:
                rating = float(row[2])
            except ValueError:
                continue
            if not 1 <= rating <= 5:
                continue
            total_sum, total_count = total_sum + rating, total_count + 1
            for i in self.work_books.get(self.canonical(row[0]), ()):
                self.rating_sum[i] += rating
                self.rating_count[i] += 1
        self.global_rating = total_sum / total_count if total_count else 3.8
        for row in table_rows(reading_log_source, progress="reading-log"):
            if len(row) < 3 or row[2] not in SHELVES:
                continue
            for i in self.work_books.get(self.canonical(row[0]), ()):
                self.shelf[SHELVES[row[2]]][i] += 1
        self.stats["ratingsTotal"] = int(total_count)
        self.stats["globalRating"] = round(self.global_rating, 3)

    # 7. co-listing, counted once per account
    def owner_books(self) -> dict[int, list[int]]:
        out = {}
        for owner, seeds in self.owner_seeds.items():
            books: set[int] = set()
            for s in seeds:
                work = self.canonical(self.edition_work.get(self.canonical(s), s) if s.startswith("/books/") else s)
                books |= self.work_books.get(work, set())
            if books:
                out[owner] = sorted(books)
        return out

    def same_book(self, a: int, b: int) -> bool:
        x, y = self.books[a], self.books[b]
        if x.get("work") and x.get("work") == y.get("work"):
            return True
        return norm_title(x.get("title", "")) == norm_title(y.get("title", "")) and bool(
            self.surnames[a] & self.surnames[b])


def co_list_neighbors(owner_books: dict[int, list[int]], n_books: int, same_book=None,
                      min_owners=MIN_OWNERS, top=NEIGHBORS):
    """Pairs listed together by >= min_owners distinct accounts, cosine-scored and shrunk."""
    chunks, per_book = [], np.zeros(n_books, dtype=np.int64)
    skipped = 0
    for books in owner_books.values():
        if len(books) > MAX_OWNER_BOOKS:
            skipped += 1
            continue
        arr = np.asarray(books, dtype=np.int64)
        per_book[arr] += 1
        if len(arr) < 2:
            continue
        a, b = np.triu_indices(len(arr), k=1)
        chunks.append(arr[a] * n_books + arr[b])
    neighbors: dict[int, list[tuple[int, float, int]]] = defaultdict(list)
    if chunks:
        codes, counts = np.unique(np.concatenate(chunks), return_counts=True)
        keep = counts >= min_owners
        codes, counts = codes[keep], counts[keep]
        for code, c in zip(codes.tolist(), counts.tolist()):
            a, b = divmod(code, n_books)
            if same_book and same_book(a, b):
                continue
            score = c / math.sqrt(per_book[a] * per_book[b]) * (c / (c + SHRINK))
            neighbors[a].append((b, score, c))
            neighbors[b].append((a, score, c))
    for k in list(neighbors):
        neighbors[k] = sorted(neighbors[k], key=lambda x: -x[1])[:top]
    return neighbors, per_book, skipped


def evaluate(owner_books: dict[int, list[int]], n_books: int, popularity: np.ndarray, same_book=None,
             max_cases=20000):
    """Hold out 20% of accounts; for each of their collections hide one book and
    ask co-listing (learned from the other 80%) and plain popularity to find it."""
    def held_out(owner):
        return (owner % 1000) < HOLDOUT_SHARE * 1000
    train = {o: b for o, b in owner_books.items() if not held_out(o)}
    test = [b for o, b in owner_books.items() if held_out(o) and 3 <= len(b) <= MAX_OWNER_BOOKS]
    neighbors, _, _ = co_list_neighbors(train, n_books, same_book)
    pop_order = np.argsort(-popularity)
    rng = np.random.default_rng(7)
    hits = {"coList": 0, "popularity": 0, "coListWithPopularity": 0}
    cases = 0
    for books in test:
        if cases >= max_cases:
            break
        hidden = int(books[rng.integers(len(books))])
        seeds = [x for x in books if x != hidden]
        scores: dict[int, float] = defaultdict(float)
        for s in seeds:
            for nb, score, _ in neighbors.get(s, ()):
                scores[nb] += score
        for s in seeds:
            scores.pop(s, None)
        top = [k for k, _ in sorted(scores.items(), key=lambda kv: -kv[1])[:10]]
        pop = [int(k) for k in pop_order[:10 + len(seeds)] if int(k) not in seeds][:10]
        blended = (top + [k for k in pop if k not in top])[:10]
        cases += 1
        hits["coList"] += hidden in top
        hits["popularity"] += hidden in pop
        hits["coListWithPopularity"] += hidden in blended
    rate = {k: round(v / cases, 4) if cases else None for k, v in hits.items()}
    return {"heldOutCollections": cases, "hitAt10": rate,
            "liftOverPopularity": round(rate["coListWithPopularity"] / rate["popularity"], 2)
            if cases and rate["popularity"] else None}


def sql_text(value) -> str:
    return "'" + str(value).replace("'", "''") + "'"


def write_outputs(sig: Signals, out_dir: str, neighbors, per_book, evaluation, skipped):
    os.makedirs(out_dir, exist_ok=True)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    books, rows = sig.books, 0
    works_per_book = np.zeros(len(books), dtype=np.int64)
    for indices in sig.work_books.values():
        for i in indices:
            works_per_book[i] += 1
    prior, weight = sig.global_rating, RATING_PRIOR_WEIGHT
    with open(os.path.join(out_dir, "book-signals.sql"), "w") as out:
        for i, b in enumerate(books):
            shelved = int(sig.shelf["want"][i] + sig.shelf["reading"][i] + sig.shelf["read"][i])
            rc = int(sig.rating_count[i])
            nbs = [[books[j]["id"], round(s, 4), int(c)] for j, s, c in neighbors.get(i, [])]
            if not (shelved or rc or nbs or per_book[i]):
                continue
            mean = round(sig.rating_sum[i] / rc, 3) if rc else None
            bayes = round((sig.rating_sum[i] + prior * weight) / (rc + weight), 3) if rc else None
            values = [sql_text(b["id"]), sql_text(SOURCE_VERSION), str(int(works_per_book[i])), str(shelved),
                      str(int(sig.shelf["read"][i])), str(rc), "NULL" if mean is None else str(mean),
                      "NULL" if bayes is None else str(bayes), str(int(per_book[i])),
                      sql_text(json.dumps(nbs, separators=(",", ":"))), sql_text(now)]
            out.write("INSERT OR REPLACE INTO recommendation_book_signals(product_id,source_version,ol_works,"
                      "shelved,finished,rating_count,rating_mean,rating_bayes,list_owners,neighbors_json,updated_at) "
                      f"VALUES({','.join(values)});\n")
            rows += 1
    matched = sum(1 for i in range(len(books)) if works_per_book[i])
    shelved_total = sig.shelf["want"] + sig.shelf["reading"] + sig.shelf["read"]
    titles = {i: books[i]["title"] for i in range(len(books))}
    examples = {}
    for i in np.argsort(-shelved_total)[:12].tolist():
        if shelved_total[i] <= 0:
            continue
        examples[titles[i][:60]] = {"shelved": int(shelved_total[i]), "ratings": int(sig.rating_count[i]),
                                    "coListed": [titles[j][:50] for j, _, _ in neighbors.get(i, [])[:5]]}
    report = {
        "sourceVersion": SOURCE_VERSION, "generatedAt": now, "books": len(books), "rows": rows,
        "matchedBooks": matched, "matchedShare": round(matched / max(1, len(books)), 4),
        "matches": sig.match_kind, "booksWithShelves": int((shelved_total > 0).sum()),
        "booksWithRatings": int((sig.rating_count > 0).sum()),
        "booksWithCoListNeighbors": len(neighbors), "accountsSkippedAsBulk": skipped,
        "minAccountsPerPair": MIN_OWNERS, "evaluation": evaluation, "stats": sig.stats, "examples": examples,
    }
    with open(os.path.join(out_dir, "report.json"), "w") as handle:
        json.dump(report, handle, indent=2)
    return report


def run(books_path: str, sources: dict[str, str], out_dir: str, log_fn=log):
    books = [json.loads(line) for line in open(books_path) if line.strip()]
    sig = Signals(books, log_fn)
    sig.read_lists(sources["lists"])
    sig.read_redirects(sources["redirects"])
    sig.read_editions(sources["editions"])
    sig.read_works_and_authors(sources["works"], sources["authors"])
    sig.read_counts(sources["ratings"], sources["reading-log"])
    owner_books = sig.owner_books()
    shelved = (sig.shelf["want"] + sig.shelf["reading"] + sig.shelf["read"]).astype(float)
    downloads = np.array([float(b.get("downloads") or 0) for b in books])
    popularity = shelved + downloads / 1000.0
    evaluation = evaluate(owner_books, len(books), popularity, sig.same_book)
    neighbors, per_book, skipped = co_list_neighbors(owner_books, len(books), sig.same_book)
    sig.owner_seeds.clear()  # nothing about accounts outlives the run
    return write_outputs(sig, out_dir, neighbors, per_book, evaluation, skipped)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("books")
    parser.add_argument("--out", required=True)
    parser.add_argument("--dumps", default="https://openlibrary.org/data",
                        help="directory or base URL holding ol_dump_<name>_latest.txt.gz")
    parser.add_argument("--min-matched-share", type=float, default=0.0)
    parser.add_argument("--min-lift", type=float, default=0.0)
    args = parser.parse_args()
    sources = {name: f"{args.dumps.rstrip('/')}/ol_dump_{name}_latest.txt.gz" for name in DUMP_NAMES}
    report = run(args.books, sources, args.out)
    print(json.dumps({k: report[k] for k in ("rows", "matchedShare", "booksWithCoListNeighbors", "evaluation")},
                     indent=2))
    lift = (report["evaluation"] or {}).get("liftOverPopularity") or 0
    if report["matchedShare"] < args.min_matched_share:
        sys.exit(f"matched share {report['matchedShare']} below {args.min_matched_share}")
    if args.min_lift and lift < args.min_lift:
        sys.exit(f"lift over popularity {lift} below {args.min_lift}")


if __name__ == "__main__":
    main()
