"""Unit checks for build_book_profiles.py (catalog-only model; no downloads)."""
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import build_book_profiles as b  # noqa: E402


def book(i, title, description, subjects=(), shelves=(), author="a", work=None, language="en", **extra):
    return {
        "id": f"prd_gutenberg_{i}", "ext": str(i), "work": work or f"wrk_{i}", "title": title,
        "description": description, "language": language, "date": None, "authors": [],
        "authorIds": [author], "series": [], "subjects": list(subjects), "shelves": list(shelves),
        "taxonomy": [], "downloads": i, "minutes": None, "mood": {}, **extra,
    }


SEA = "A whaling voyage at sea aboard a ship hunting a great whale with harpoons, sailors and a captain."
VAMP = "A vampire count stalks victims in a gothic castle; blood, coffins and terror in Transylvania."


class Facets(unittest.TestCase):
    def test_form(self):
        self.assertEqual(b.book_form({"subjects": ["Napoleonic Wars, 1800-1815 -- Fiction"]}), "novel")
        self.assertEqual(b.book_form({"subjects": ["Horror tales", "Gothic fiction"]}), "novel")
        self.assertEqual(b.book_form({"subjects": ["Fairy tales -- Germany"]}), "children")
        self.assertEqual(b.book_form({"subjects": ["Short stories, English"]}), "short stories")
        self.assertEqual(b.book_form({"subjects": ["Adventure stories", "Sea stories"]}), "unknown")
        self.assertEqual(b.book_form({"subjects": ["Cooking, American"]}), "reference & how-to")
        self.assertEqual(b.book_form({"subjects": [], "taxonomy": ["fiction/classics"]}), "novel")
        self.assertEqual(
            b.book_form({"subjects": ["Ireland -- Politics and government", "Political satire, English"],
                         "taxonomy": ["fiction/classics"]}), "essays",
            "library headings outrank store categories")

    def test_year(self):
        self.assertEqual(b.book_year({"date": "1851-10-18"}), (1851, "date"))
        self.assertEqual(b.book_year({"description": "is a novel published in 1813. It follows"}), (1813, "summary"))
        self.assertEqual(b.book_year({"description": "written around 1600 by"}), (1600, "summary"))
        self.assertEqual(b.book_year({"authors": [{"birth": 1819, "death": 1891}]}), (1864, "author"))
        self.assertEqual(b.book_year({"description": "set in 1789"})[1], "unknown", "setting is not writing")

    def test_headings(self):
        self.assertEqual(b.clean_heading("Whaling -- Fiction"), ["whaling"])
        self.assertEqual(b.clean_heading("Holmes, Sherlock (Fictitious character) -- Fiction"), ["holmes, sherlock"])
        self.assertEqual(b.clean_heading("Great Britain -- History -- 1714-1837"), ["great britain", "history"])
        terms = b.subject_terms(book(1, "x", "", subjects=["Vampires -- Fiction"],
                                     shelves=["Best Books Ever Listings", "Category: Horror"]))
        self.assertIn("vampires", terms)
        self.assertIn("shelf:horror", terms)
        self.assertFalse(any("best books" in t for t in terms), "curation lists are dropped")


class Neighbours(unittest.TestCase):
    def build(self):
        books = [
            book(1, "Moby Dick", SEA, ["Whaling -- Fiction", "Sea stories"], author="melville"),
            book(2, "Moby Dick", SEA, ["Whaling -- Fiction"], author="melville", work="wrk_other_edition"),
            book(3, "The Whale Hunt", SEA + " Storms.", ["Whaling -- Fiction", "Sea stories"], author="x"),
            book(4, "Typee", SEA + " Islands.", ["Sea stories"], author="melville"),
            book(5, "Omoo", SEA + " Tahiti.", ["Sea stories"], author="melville"),
            book(6, "Redburn", SEA + " Liverpool.", ["Sea stories"], author="melville"),
            book(7, "Dracula", VAMP, ["Vampires -- Fiction", "Horror tales"], author="stoker"),
            book(8, "Carmilla", VAMP + " A young woman.", ["Vampires -- Fiction"], author="le fanu"),
            book(9, "La Baleine", SEA, ["Whaling -- Fiction"], author="y", language="fr"),
            book(10, "Cookbook", "Recipes for bread, soup and pies with flour and butter.", ["Cooking"], author="z"),
        ]
        return books, {p["id"]: p for p in b.build(books, None, log=lambda *_: None)["profiles"]}

    def test_similar_first_and_explained(self):
        books, profiles = self.build()
        dracula = [n for n, _ in profiles["prd_gutenberg_7"]["neighbors"]]
        self.assertEqual(dracula[0], "prd_gutenberg_8", "Carmilla is Dracula's nearest")
        self.assertIn("Vampires", profiles["prd_gutenberg_7"]["facets"]["s"], "display case kept")

    def test_editions_merged_and_author_capped(self):
        _, profiles = self.build()
        moby = [n for n, _ in profiles["prd_gutenberg_1"]["neighbors"]]
        self.assertNotIn("prd_gutenberg_2", moby, "another edition of the same title is not 'similar'")
        melville = [n for n in moby if n in {"prd_gutenberg_4", "prd_gutenberg_5", "prd_gutenberg_6"}]
        self.assertLessEqual(len(melville), b.AUTHOR_CAP)

    def test_language_preference(self):
        _, profiles = self.build()
        moby = [n for n, _ in profiles["prd_gutenberg_1"]["neighbors"]]
        self.assertLess(moby.index("prd_gutenberg_3"), moby.index("prd_gutenberg_9"))

    def test_vector_and_sql(self):
        books, profiles = self.build()
        import base64
        self.assertTrue(0 < len(base64.b64decode(profiles["prd_gutenberg_1"]["vector"])) <= b.TASTE_DIMS)
        path = os.path.join(os.environ.get("TMPDIR", "/tmp"), "profiles-test.sql")
        b.write_sql(path, [{"id": "prd_gutenberg_1", "neighbors": [["prd_gutenberg_3", 0.5]],
                            "facets": {"s": ["Pilgrim's Progress"]}, "vector": "AA=="}], "2026-01-01T00:00:00Z")
        line = open(path).read()
        self.assertIn("Pilgrim''s Progress", line, "quotes are escaped")
        self.assertTrue(line.startswith("INSERT OR REPLACE INTO recommendation_book_profiles("))

    def test_golden_file(self):
        cases = json.load(open(os.path.join(os.path.dirname(__file__), "golden-similar-books.json")))["cases"]
        self.assertGreaterEqual(len(cases), 20)
        for case in cases:
            self.assertNotIn(case["anchor"], case["similar"])


if __name__ == "__main__":
    unittest.main()
