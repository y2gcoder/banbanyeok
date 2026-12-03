"""Run check-worker-preview-urls.py against a loopback fake Cloudflare API; never contacts Cloudflare."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import unittest

SCRIPT = Path(__file__).with_name("check-worker-preview-urls.py")
ACCOUNT = "0123456789abcdef0123456789abcdef"
TOKEN = "synthetic-token-value"
PATH = f"/client/v4/accounts/{ACCOUNT}/workers/scripts/banbanyeok-web/subdomain"


class PreviewUrls(unittest.TestCase):
    def check(self, status, payload):
        seen = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_GET(self):
                seen.append((self.path, self.headers.get("Authorization")))
                body = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(body)

        with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                env = {
                    "PATH": os.environ["PATH"],
                    "CLOUDFLARE_API_TOKEN": TOKEN,
                    "CLOUDFLARE_ACCOUNT_ID": ACCOUNT,
                    "CLOUDFLARE_API_BASE_URL": f"http://127.0.0.1:{server.server_port}/client/v4",
                }
                result = subprocess.run(
                    [sys.executable, "-B", str(SCRIPT), "banbanyeok-web"],
                    env=env, capture_output=True, text=True, timeout=15,
                )
            finally:
                server.shutdown()
                thread.join()
        self.assertEqual(seen, [(PATH, f"Bearer {TOKEN}")])
        self.assertNotIn(TOKEN, result.stdout + result.stderr)
        return result

    def envelope(self, result):
        return {"success": True, "errors": [], "messages": [], "result": result}

    def test_disabled_passes(self):
        result = self.check(200, self.envelope({"enabled": True, "previews_enabled": False}))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("꺼짐", result.stdout)

    def test_enabled_stops_before_deploy(self):
        result = self.check(200, self.envelope({"enabled": True, "previews_enabled": True}))
        self.assertEqual(result.returncode, 1)
        self.assertIn("켜져 있습니다", result.stderr)

    def test_unknown_or_unreadable_stops_before_deploy(self):
        for status, payload in (
            (200, self.envelope({"enabled": True})),
            (200, {"success": False, "errors": [{"code": 10000}], "result": None}),
            (403, {"success": False, "errors": [{"code": 10000, "message": "Authentication error"}]}),
            (200, b"not json"),
        ):
            with self.subTest(status=status, payload=payload):
                result = self.check(status, payload)
                self.assertEqual(result.returncode, 1, result.stdout)
                self.assertIn("배포하지 않습니다", result.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
