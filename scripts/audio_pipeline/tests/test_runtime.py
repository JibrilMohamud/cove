"""Runtime regressions without model downloads or live backend credentials."""
from __future__ import annotations

import errno
import io
import os
import pathlib
import tempfile
import unittest
from contextlib import redirect_stdout
from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient

from scripts.audio_pipeline import model_storage, runner, service, worker


class ModelStorageTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.cache = pathlib.Path(self.directory.name)
        self.files = [
            SimpleNamespace(rfilename=name, size=size)
            for name, size in [
                ("model.bin", 145_000_000), ("config.json", 100),
                ("tokenizer.json", 1000), ("vocabulary.txt", 500),
                ("README.md", 200), ("unneeded.bin", 500_000_000),
            ]
        ]
        self.info = SimpleNamespace(sha="a" * 40, siblings=self.files)
        self.api = self.enterContext(patch("huggingface_hub.HfApi"))
        self.api.return_value.model_info.return_value = self.info
        self.cached = self.enterContext(patch("huggingface_hub.try_to_load_from_cache", return_value=None))
        self.download = self.enterContext(patch("huggingface_hub.snapshot_download", return_value="/snapshot"))
        self.disk = self.enterContext(patch.object(model_storage.shutil, "disk_usage"))
        self.disk.return_value.free = 400 * 1024 * 1024

    def prepare(self, model="base.en"):
        return model_storage.prepare_model(model, self.cache)

    def test_download_is_pinned_and_excludes_unneeded_files(self):
        self.assertEqual(self.prepare(), "/snapshot")
        arguments = self.download.call_args.kwargs
        self.assertEqual(arguments["revision"], self.info.sha)
        self.assertEqual(set(arguments["allow_patterns"]), {"config.json", "model.bin", "tokenizer.json", "vocabulary.txt"})
        self.assertEqual(arguments["max_workers"], 1)
        self.assertFalse(arguments["token"])

    def test_oversized_fallback_is_rejected_before_download(self):
        self.files[0].size = 484_000_000
        with self.assertRaises(model_storage.ModelStorageUnavailable):
            self.prepare("small.en")
        self.download.assert_not_called()

    def test_reserve_is_preserved_even_if_model_alone_fits(self):
        self.disk.return_value.free = 146_000_000
        with self.assertRaises(model_storage.ModelStorageUnavailable):
            self.prepare()
        self.download.assert_not_called()

    def test_complete_cached_files_do_not_need_download_space(self):
        paths = {}
        for file in self.files[:4]:
            path = self.cache / file.rfilename
            with path.open("wb") as stream:
                stream.truncate(file.size)
            paths[file.rfilename] = str(path)
        self.cached.side_effect = lambda repo, filename, **kwargs: paths.get(filename)
        self.disk.return_value.free = model_storage.RESERVE_BYTES
        self.assertEqual(self.prepare(), "/snapshot")

    def test_truncated_cache_file_does_not_count_as_complete(self):
        path = self.cache / "model.bin"
        path.write_bytes(b"incomplete")
        self.cached.return_value = str(path)
        self.disk.return_value.free = model_storage.RESERVE_BYTES
        with self.assertRaises(model_storage.ModelStorageUnavailable):
            self.prepare()
        self.download.assert_not_called()

    def test_unknown_size_does_not_start_unbounded_download(self):
        self.files[0].size = None
        with self.assertRaisesRegex(RuntimeError, "verified file size"):
            self.prepare()
        self.download.assert_not_called()

    def test_missing_required_file_does_not_download(self):
        self.info.siblings = self.files[1:]
        with self.assertRaisesRegex(RuntimeError, "incomplete"):
            self.prepare()
        self.download.assert_not_called()

    def test_disk_exhaustion_during_download_is_reviewable(self):
        self.download.side_effect = OSError(errno.ENOSPC, "No space left")
        with self.assertRaises(model_storage.ModelStorageUnavailable):
            self.prepare()

    def test_compact_multilingual_model_is_supported(self):
        self.assertEqual(model_storage.MODEL_REPOSITORIES["tiny"], "Systran/faster-whisper-tiny")

    def test_network_failure_remains_retryable(self):
        self.download.side_effect = TimeoutError("network timeout")
        with self.assertRaises(TimeoutError):
            self.prepare()


class WorkerCacheTests(unittest.TestCase):
    def test_paused_compute_does_not_prepare_cache_or_run_processing(self):
        with patch.object(worker, "reserve_compute", return_value=False), patch.object(worker, "_prepare_runtime_cache") as prepare, patch.object(runner, "run") as run:
            self.assertFalse(worker.execute_pipeline(worker.RunRequest()))
            prepare.assert_not_called()
            run.assert_not_called()

    def test_admission_uses_gateway_and_fails_closed(self):
        with patch.object(worker, "pipeline_config", return_value={"siteUrl": "https://backend.test", "gatewayToken": "gateway"}), patch.object(worker.urllib.request, "urlopen") as opening:
            opening.return_value.__enter__.return_value = io.BytesIO(b'{"allowed":false,"reason":"paused"}')
            self.assertFalse(worker.reserve_compute())
            request = opening.call_args.args[0]
            self.assertEqual(request.full_url, "https://backend.test/__cove/ingestion/audio-admission")
            self.assertEqual(request.get_header("X-cove-backend-token"), "gateway")
            self.assertEqual(request.data, b'{"reserve": true}')
            opening.side_effect = TimeoutError("backend unavailable")
            with self.assertRaises(TimeoutError):
                worker.reserve_compute()

    def test_audio_run_owns_rdf_cache_and_preserves_active_legacy_entries(self):
        with tempfile.TemporaryDirectory() as root_text:
            root = pathlib.Path(root_text)
            with patch.multiple(
                worker,
                RUN_ROOT=root / "runs",
                RDF_CACHE=root / "rdf",
                MODEL_CACHE=root / "models",
                RUNTIME_HOME=root / "runtime",
                XDG_CACHE=root / "xdg",
                HF_HOME=root / "hf",
                NUMBA_CACHE=root / "numba",
            ), patch.dict(os.environ):
                worker.RDF_CACHE.mkdir()
                stale = worker.RDF_CACHE / "old.rdf"
                active = worker.RDF_CACHE / "current.rdf"
                stale.write_text("stale")
                active.write_text("current")
                import time
                old_time = time.time() - worker.STALE_RUN_SECONDS - 120
                os.utime(stale, (old_time, old_time))
                original_tempdir = tempfile.tempdir
                try:
                    scratch = worker._prepare_runtime_cache()
                    self.assertTrue(scratch.exists())
                    self.assertEqual(os.environ["FORE_RDF_CACHE"], str(scratch / "rdf"))
                    self.assertFalse(stale.exists())
                    self.assertTrue(active.exists())
                    self.assertEqual(worker.MODEL_CACHE, pathlib.Path(os.environ["FORE_MODEL_CACHE"]))
                finally:
                    tempfile.tempdir = original_tempdir


class HostedBiosyncTests(unittest.TestCase):
    def test_hosted_words_match_exact_epub_without_fabricating_confidence(self):
        from scripts.audio_pipeline.align import align
        index_words = [
            {
                "text": f"word{i}",
                "norm": f"word{i}",
                "cfi": f"epubcfi(/6/2!/4/2:{i * 8})",
                "endCfi": f"epubcfi(/6/2!/4/2:{i * 8 + 5})",
                "href": "OPS/chapter.xhtml",
            }
            for i in range(55)
        ]
        transcript = {
            "engine": "cloudflare-workers-ai-whisper",
            "confidenceMode": "unreported",
            "duration": 35.0,
            "words": [
                {
                    "text": f"word{i}",
                    "start": i * 0.5,
                    "end": i * 0.5 + 0.4,
                    "probability": None,
                }
                for i in range(55)
            ],
        }
        checked = align(
            {"words": index_words, "epubSha256": "a" * 64},
            transcript,
            "02",
            "b" * 64,
        )
        self.assertEqual(checked["status"], "checked")
        self.assertEqual(checked["verification"]["confidenceMode"], "unreported")
        self.assertIsNone(checked["verification"]["minWordProbability"])
        self.assertTrue(all(w["probability"] is None for w in checked["words"]))
        self.assertGreaterEqual(checked["verification"]["coverage"], .9)
        # Independent ASR may return zero-length or overlapping token spans.
        # Keep those tokens in the speech/coverage count, but publish neither.
        transcript["words"][20]["end"] = transcript["words"][20]["start"]
        transcript["words"][21]["start"] = transcript["words"][19]["end"] - .1
        repaired = align({"words": index_words, "epubSha256": "a" * 64}, transcript, "02", "b" * 64)
        self.assertEqual(repaired["status"], "checked")
        self.assertTrue({20, 21}.isdisjoint({word["wordIndex"] for word in repaired["words"]}))
        self.assertEqual(repaired["verification"]["spokenWords"], 55)
        self.assertLess(repaired["verification"]["coverage"], 1)
        self.assertTrue(all(word["end"] > word["start"] for word in repaired["words"]))
        transcript["engine"] = "untrusted-external-timing"
        with self.assertRaisesRegex(ValueError, "only allowed"):
            align({"words": index_words, "epubSha256": "a" * 64}, transcript, "02", "b" * 64)

    def test_short_exact_islands_between_long_anchors_are_retained(self):
        from scripts.audio_pipeline.align import align
        book = [
            {
                "text": f"word{i}",
                "norm": f"word{i}",
                "cfi": f"epubcfi(/6/2!/4/2:{i * 8})",
                "endCfi": f"epubcfi(/6/2!/4/2:{i * 8 + 5})",
                "href": "OPS/chapter.xhtml",
            }
            for i in range(80)
        ]
        errors = {20, 24, 34, 38}
        speech = [
            {
                "text": f"wrong{i}" if i in errors else f"word{i}",
                "start": i * 0.4,
                "end": i * 0.4 + 0.3,
                "probability": None,
            }
            for i in range(80)
        ]
        transcript = {
            "engine": "cloudflare-workers-ai-whisper",
            "confidenceMode": "unreported",
            "duration": 36,
            "words": speech,
        }
        checked = align({"words": book, "epubSha256": "a" * 64}, transcript, "02", "b" * 64)
        self.assertEqual(checked["status"], "checked")
        recovered = {word["wordIndex"] for word in checked["words"]}
        self.assertTrue({21, 22, 23, 35, 36, 37}.issubset(recovered))
        self.assertTrue(errors.isdisjoint(recovered))
        self.assertGreaterEqual(checked["verification"]["coverage"], .9)

    def test_hosted_alignment_does_not_download_audio_or_models(self):
        import pathlib
        identity = "b" * 64
        edition = {
            "id": "pg-19504",
            "bookId": "9825",
            "language": "en",
            "epubSha256": None,
            "tracks": [{"id": "02", "sha256": identity, "duration": 74.3}],
        }
        transcript = {
            "identity": {"audioSha256": identity},
            "engine": "cloudflare-workers-ai-whisper",
            "confidenceMode": "unreported",
            "duration": 74.3,
            "words": [],
        }
        checked = {"status": "checked", "version": 2}
        api = Mock()
        api.call.side_effect = lambda path, *args, **kwargs: (
            edition if path == "/audio/pg-19504"
            else transcript if path == "/pipeline/hosted-transcript/pg-19504/02"
            else {}
        )
        job = {"payload": {"editionId": "pg-19504", "trackId": "02", "audioSha256": identity}}
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {"FORE_BIOSYNC_ASR": "hosted"}), patch.object(
            runner, "text_record", return_value={"id": "9825"}
        ), patch.object(runner, "epub_source", return_value="https://www.gutenberg.org/ebooks/9825.epub"), patch.object(
            runner, "mirror_url", return_value="https://gutenberg.pglaf.org/9825.epub"
        ), patch.object(runner, "sha256", return_value="a" * 64), patch.object(
            runner, "download", side_effect=lambda url, target, **kw: (pathlib.Path(target).write_bytes(b"epub"), pathlib.Path(target))[1]
        ) as download_mock, patch.object(
            runner, "build", return_value={"epubSha256": "a" * 64, "words": []}
        ), patch.object(runner, "align", return_value=checked) as align_mock, patch.object(
            runner, "transcribe", side_effect=AssertionError("Local model must not run")
        ):
            result = runner.process_alignment(api, job, pathlib.Path(directory), 2)
        self.assertEqual(result[0], "done")
        self.assertEqual(download_mock.call_count, 1)
        self.assertEqual(align_mock.call_count, 1)
        self.assertTrue(any(call.args[0] == "/pipeline/alignment/pg-19504/02" for call in api.call.call_args_list))


class PipelineTests(unittest.TestCase):
    def test_capacity_failure_retries_only_alignment(self):
        job = {"id": "align-canary", "kind": "align", "lease_token": "test-lease"}
        api = Mock()
        api.call.side_effect = [job, {}]
        with tempfile.TemporaryDirectory() as cache:
            args = SimpleNamespace(cache=cache, no_discovery=True, kind="align", minutes=1, max_jobs=1, threads=1)
            with patch.object(runner, "Api", return_value=api), patch.object(
                runner, "process", side_effect=model_storage.ModelStorageUnavailable("model exceeds storage")
            ), patch.dict(os.environ), redirect_stdout(io.StringIO()):
                runner.run({}, args)
        api.finish.assert_called_once_with(job, "retry", "model exceeds storage")
        self.assertEqual([call.args[0] for call in api.call.call_args_list], ["/pipeline/claim", "/audio-status"])

    def test_health_returns_diagnostics_instead_of_execution_mode_string(self):
        with patch.object(service, "pipeline_config", return_value={"configured": True}):
            response = TestClient(service.app).get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertIs(response.json()["ok"], True)
        self.assertIs(response.json()["persistenceBackend"], True)
        self.assertEqual(response.json()["executionMode"], "direct")
        self.assertIs(response.json()["queueProducer"], False)

    def test_retired_queue_cannot_execute_or_reserve(self):
        with patch.object(service, "pipeline_config") as config, patch.object(
            service, "execute_pipeline"
        ) as execute:
            response = TestClient(service.app).post("/run", json={"execution_mode": "queue"})
        self.assertEqual(response.status_code, 410)
        config.assert_not_called()
        execute.assert_not_called()

    def test_direct_adapter_preserves_budget_denial(self):
        with patch.object(service, "pipeline_config", return_value={"configured": True}), patch.object(
            service, "execute_pipeline", return_value=False
        ) as execute:
            response = TestClient(service.app).post("/run", json={"execution_mode": "direct"})
        self.assertEqual(response.status_code, 200)
        self.assertIs(response.json()["executed"], False)
        self.assertEqual(response.json()["skipped"], "audio-compute-budget")
        execute.assert_called_once()

    def test_health_fails_closed_when_credentials_are_missing(self):
        with patch.object(service, "pipeline_config", side_effect=RuntimeError("missing private config")):
            response = TestClient(service.app).get("/health")
        self.assertEqual(response.status_code, 503)
        self.assertNotIn("private config", response.text)


if __name__ == "__main__":
    unittest.main()
