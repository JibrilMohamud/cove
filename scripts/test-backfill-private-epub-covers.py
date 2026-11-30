import hashlib
import importlib.util
import io
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "backfill", Path(__file__).with_name("backfill-private-epub-covers.py"))
backfill = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backfill)
fixture_spec = importlib.util.spec_from_file_location(
    "fixture", Path(__file__).with_name("test-extract-epub-covers.py"))
fixture_module = importlib.util.module_from_spec(fixture_spec)
fixture_spec.loader.exec_module(fixture_module)


class Missing(Exception):
    response = {"Error": {"Code": "404"}}


class Bucket:
    def __init__(self, data):
        self.objects = {"epubs/84.epub": {"Body": data, "ContentLength": len(data)}}
        self.puts = 0

    def head_object(self, Bucket, Key):
        assert Bucket == backfill.BUCKET
        if Key not in self.objects:
            raise Missing()
        return self.objects[Key]

    def get_object(self, Bucket, Key):
        return {**self.head_object(Bucket, Key), "Body": io.BytesIO(self.objects[Key]["Body"])}

    def put_object(self, Bucket, Key, Body, **metadata):
        assert Bucket == backfill.BUCKET
        self.puts += 1
        self.objects[Key] = {"Body": Body, "ContentLength": len(Body), **metadata}


class BackfillTests(unittest.TestCase):
    def test_hash_approval_and_idempotent_private_publication(self):
        data = fixture_module.fixture()
        bucket = Bucket(data)
        row = {"id": "84", "object_key": "epubs/84.epub",
               "sha256": hashlib.sha256(data).hexdigest(), "approved_public_cover": True,
               "approval_reference": "fixture independent review"}
        self.assertEqual(backfill.process(bucket, {**row, "approved_public_cover": False})["status"], "denied")
        self.assertEqual(bucket.puts, 0)
        with tempfile.TemporaryDirectory() as directory:
            receipt = Path(directory) / "receipt.jsonl"
            self.assertEqual(backfill.run(bucket, [row], receipt), {"published-private": 1})
            self.assertEqual(backfill.run(bucket, [row], receipt), {"verified": 1})
            self.assertEqual(len(receipt.read_text().splitlines()), 2)
        self.assertEqual(bucket.puts, 1)
        self.assertEqual(bucket.objects["epubs/84.epub"]["Body"], data)
        derivative = next(k for k in bucket.objects if k.startswith("derived/"))
        self.assertIn(row["sha256"], derivative)
        bucket.objects[derivative]["Body"] = b"invalid"
        with self.assertRaisesRegex(ValueError, "integrity"):
            backfill.process(bucket, row)

    def test_unapproved_or_hash_mismatched_input_cannot_publish(self):
        bucket = Bucket(fixture_module.fixture())
        row = {"id": "84", "object_key": "epubs/84.epub", "sha256": "a" * 64,
               "approved_public_cover": True, "approval_reference": "fixture"}
        with self.assertRaisesRegex(ValueError, "integrity"):
            backfill.process(bucket, row)
        self.assertEqual(backfill.process(bucket, {**row, "object_key": "private/other.epub"})["status"], "denied")
        self.assertEqual(bucket.puts, 0)


if __name__ == "__main__":
    unittest.main()
