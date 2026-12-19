"""Offline checks for the first-launch downloader, without touching user caches."""
import contextlib
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "bootstrap", Path(__file__).resolve().parents[1] / "plugins/dsh-skydivekit/bootstrap.py")
bootstrap = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bootstrap)


class DownloadTests(unittest.TestCase):
    def test_progress_cache_and_corrupted_cache_recovery(self):
        payload = b"fixture" * 100000
        digest = hashlib.sha256(payload).hexdigest()
        def response(*args, **kwargs):
            result = io.BytesIO(payload)
            result.headers = {"Content-Length": str(len(payload))}
            return result
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(bootstrap, "CACHE", Path(directory)), patch.object(
                bootstrap.urllib.request, "urlopen", side_effect=response) as request:
                output = io.StringIO()
                with contextlib.redirect_stdout(output):
                    target = bootstrap.download("fixture", "https://example.invalid/file", digest)
                    self.assertEqual(target.read_bytes(), payload)
                    bootstrap.download("fixture", "https://example.invalid/file", digest)
                    self.assertEqual(request.call_count, 1)
                    target.write_bytes(b"corrupted")
                    bootstrap.download("fixture", "https://example.invalid/file", digest)
                self.assertEqual(request.call_count, 2)
                self.assertEqual(target.read_bytes(), payload)
                final = json.loads(output.getvalue().splitlines()[-1])
                self.assertEqual(final, {"download": len(payload), "total": len(payload)})

    def test_failed_verification_never_publishes_download(self):
        response = io.BytesIO(b"wrong")
        response.headers = {}
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(bootstrap, "CACHE", Path(directory)), patch.object(
                bootstrap.urllib.request, "urlopen", return_value=response):
                with contextlib.redirect_stdout(io.StringIO()), self.assertRaisesRegex(ValueError, "Checksum"):
                    bootstrap.download("fixture", "https://example.invalid/file", "0" * 64)
                self.assertEqual(list(Path(directory).iterdir()), [])


if __name__ == "__main__":
    unittest.main()
