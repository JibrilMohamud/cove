"""Checks for build_open_library_signals.py on small dumps in Open Library's formats."""
import gzip
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import build_open_library_signals as ol  # noqa: E402


def book(i, title, author, work=None):
    return {"id": f"prd_gutenberg_{i}", "ext": str(i), "work": work or f"wrk_{i}", "title": title,
            "authors": [{"name": author}], "downloads": i}


BOOKS = [
    book(345, "Dracula", "Stoker, Bram"),
    book(84, "Frankenstein; Or, The Modern Prometheus", "Shelley, Mary Wollstonecraft"),
    book(174, "The Picture of Dorian Gray", "Wilde, Oscar"),
    book(1342, "Pride and Prejudice", "Austen, Jane"),
    book(42324, "Frankenstein; Or, The Modern Prometheus", "Shelley, Mary Wollstonecraft", work="wrk_84"),
    book(9999, "Poems", "Nobody, A."),
]


def typed(kind, key, data):
    return f"/type/{kind}\t{key}\t1\t2024-01-01T00:00:00\t{json.dumps(data)}\n"


class Fixture:
    def __init__(self, root, owners_for_pair=3):
        self.root = root
        lists = []
        # owners_for_pair accounts list Dracula with Frankenstein (one via an edition, one via a merged work)
        for n in range(owners_for_pair):
            seeds = [{"key": "/works/OL1W"}, {"key": "/works/OL2W" if n else "/books/OL20M"}]
            if n == 1:
                seeds[1] = {"key": "/works/OL2OLDW"}
            lists.append(typed("list", f"/people/reader{n}/lists/OL{n}L", {"name": "Gothic", "seeds": seeds}))
        # the same account twice counts once
        lists.append(typed("list", "/people/reader0/lists/OL99L",
                           {"seeds": [{"key": "/works/OL1W"}, {"key": "/works/OL2W"}]}))
        # two accounts only: Dracula + Pride and Prejudice stays private
        for n in range(2):
            lists.append(typed("list", f"/people/other{n}/lists/OL5{n}L",
                               {"seeds": [{"key": "/works/OL1W"}, {"key": "/works/OL4W"}, "subject:horror"]}))
        self.write("lists", lists)
        self.write("redirects", [typed("redirect", "/works/OL2OLDW", {"location": "/works/OL2W"})])
        self.write("editions", [
            typed("edition", "/books/OL10M", {"works": [{"key": "/works/OL1W"}],
                                               "identifiers": {"project_gutenberg": ["345"]}}),
            typed("edition", "/books/OL20M", {"works": [{"key": "/works/OL2W"}]}),
            typed("edition", "/books/OL40M", {"works": [{"key": "/works/OL4W"}],
                                               "identifiers": {"project_gutenberg": ["etext01342"]}}),
            "malformed line without tabs\n",
        ])
        self.write("works", [
            typed("work", "/works/OL2W", {"title": "Frankenstein", "authors": [{"author": {"key": "/authors/OL2A"}}]}),
            typed("work", "/works/OL3W", {"title": "The Picture of Dorian Gray",
                                          "authors": [{"author": {"key": "/authors/OL3A"}}]}),
            typed("work", "/works/OL6W", {"title": "Poems", "authors": [{"author": {"key": "/authors/OL6A"}}]}),
        ])
        self.write("authors", [
            typed("author", "/authors/OL2A", {"name": "Mary Shelley"}),
            typed("author", "/authors/OL3A", {"name": "Oscar Wilde"}),
            typed("author", "/authors/OL6A", {"name": "Emily Dickinson"}),
        ])
        ratings = ["/works/OL1W\t\t5\t2020-01-01\n"] * 4 + ["/works/OL1W\t/books/OL10M\t4\t2020-01-01\n"]
        ratings += ["/works/OL9W\t\t1\t2020-01-01\n"] * 5  # unmatched book still shapes the global mean
        self.write("ratings", ratings)
        self.write("reading-log", ["/works/OL1W\t\tWant to Read\t2020-01-01\n"] * 3 +
                   ["/works/OL1W\t\tAlready Read\t2020-01-01\n"] * 2 +
                   ["/works/OL2OLDW\t\tCurrently Reading\t2020-01-01\n"])

    def write(self, name, lines):
        with gzip.open(os.path.join(self.root, f"ol_dump_{name}_latest.txt.gz"), "wt") as handle:
            handle.writelines(lines)

    def sources(self):
        return {n: os.path.join(self.root, f"ol_dump_{n}_latest.txt.gz") for n in ol.DUMP_NAMES}


class Normalising(unittest.TestCase):
    def test_titles_and_names(self):
        self.assertEqual(ol.norm_title("Frankenstein; Or, The Modern Prometheus"), "frankenstein")
        self.assertEqual(ol.norm_title("The Adventures of Tom Sawyer"), "adventures of tom sawyer")
        self.assertEqual(ol.norm_title("Les Misérables"), "miserables")
        self.assertEqual(ol.surname("Shelley, Mary Wollstonecraft"), "shelley")
        self.assertEqual(ol.surname("Mary Shelley"), "shelley")
        self.assertEqual(ol.surname("Martin Luther King Jr."), "king")


class Pipeline(unittest.TestCase):
    def run_fixture(self, owners=3):
        with tempfile.TemporaryDirectory() as root:
            fx = Fixture(root, owners)
            report = ol.run(os.path.join(self.write_books(root)), fx.sources(), os.path.join(root, "out"),
                            log_fn=lambda *_: None)
            rows = open(os.path.join(root, "out", "book-signals.sql")).read().splitlines()
        return report, {r.split("VALUES('")[1].split("'")[0]: r for r in rows}

    def write_books(self, root):
        path = os.path.join(root, "books.jsonl")
        with open(path, "w") as handle:
            handle.writelines(json.dumps(b) + "\n" for b in BOOKS)
        return path

    def test_matching(self):
        report, rows = self.run_fixture()
        self.assertEqual(report["matches"]["gutenberg-id"], 2, "Dracula and P&P by Gutenberg id")
        # both Cove Frankenstein editions via title+author; Dorian Gray too; "Poems" by another author is not
        self.assertEqual(report["matches"]["title-author"], 3)
        self.assertNotIn("prd_gutenberg_9999", rows)

    def test_counts_and_rating(self):
        _, rows = self.run_fixture()
        dracula = rows["prd_gutenberg_345"]
        values = dracula.split("VALUES(")[1]
        # ol_works=1, shelved=5, finished=2, rating_count=5, mean 4.8
        self.assertIn(",1,5,2,5,4.8,", values)
        global_mean = (4 * 5 + 4 + 5) / 10
        bayes = round((24 + global_mean * ol.RATING_PRIOR_WEIGHT) / (5 + ol.RATING_PRIOR_WEIGHT), 3)
        self.assertIn(f",{bayes},", values, "few ratings are pulled toward the global mean")
        self.assertIn(",1,1,0,0,NULL,NULL,", rows["prd_gutenberg_84"].split("VALUES(")[1],
                      "merged work's shelf entry counts")

    def test_co_listing_privacy_floor(self):
        _, rows = self.run_fixture(owners=3)
        neighbors = json.loads(rows["prd_gutenberg_345"].split(",'[")[1].split("]',")[0].join(["[", "]"]))
        ids = [n[0] for n in neighbors]
        self.assertIn("prd_gutenberg_84", ids)
        self.assertIn("prd_gutenberg_42324", ids)
        self.assertEqual([n[2] for n in neighbors if n[0] == "prd_gutenberg_84"], [3],
                         "an account with two lists counts once")
        self.assertNotIn("prd_gutenberg_1342", ids, "pairs from fewer than 3 accounts are dropped")
        self.assertNotIn("prd_gutenberg_42324", [
            n[0] for n in json.loads(rows["prd_gutenberg_84"].split(",'[")[1].split("]',")[0].join(["[", "]"]))],
            "two editions of the same work are not each other's neighbours")
        _, few = self.run_fixture(owners=2)
        self.assertIn(",'[]',", few["prd_gutenberg_345"])

    def test_no_account_data_in_outputs(self):
        with tempfile.TemporaryDirectory() as root:
            fx = Fixture(root)
            ol.run(self.write_books(root), fx.sources(), os.path.join(root, "out"), log_fn=lambda *_: None)
            text = open(os.path.join(root, "out", "book-signals.sql")).read()
            text += open(os.path.join(root, "out", "report.json")).read()
        for word in ("reader0", "other1", "/people/", "Gothic"):
            self.assertNotIn(word, text)

    def test_evaluation_shape(self):
        owners = {o: [0, 1, 2] for o in range(1000, 3000)}
        result = ol.evaluate(owners, 4, ol.np.array([0.0, 0.0, 0.0, 9.0]))
        self.assertGreater(result["heldOutCollections"], 0)
        self.assertEqual(result["hitAt10"]["coList"], 1.0)


if __name__ == "__main__":
    unittest.main()
