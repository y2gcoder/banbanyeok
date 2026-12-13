"""Exercise upload, 0% staging, HTTP checks, promotion and rollback without Cloudflare."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest

SCRIPTS = Path(__file__).resolve().parent
OLD = "11111111-1111-1111-1111-111111111111"
NEW = "22222222-2222-2222-2222-222222222222"
USER_AGENT = "banbanyeok-worker-candidate/1"
SLUG = "k3a-ryf"
SITE = "https://example.invalid"
PAIR = f"/meet/{SLUG}"
CHUNK = "/_next/static/chunks/app.js"
LINK = "?v=1&o=k3a.ryf&m=f"
IMMUTABLE = "public, max-age=31536000, immutable"
ASSETS_AND_API = ("/sitemap.xml", "/opengraph-image", f"{PAIR}/opengraph-image", CHUNK, "/api/healthz")
RENDERED = (f"/result{LINK}", f"/s/og{LINK}")
SITEMAP = (
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
    f"<url><loc>{SITE}/</loc></url><url><loc>{SITE}{PAIR}</loc></url></urlset>"
).encode()
IMAGE = b"fake static asset fixture"
SCRIPT = b"console.log('chunk')"
PNG = b"\x89PNG\r\n\x1a\nfake dynamic card"
SHA = "1234567890abcdef1234567890abcdef12345678"
BUILD_OUTPUT = Path(".cloudflare/output/v1")
WORKER_OUTPUT = BUILD_OUTPUT / "workers/default"


def version(version_id, percentage):
    return {"version_id": version_id, "percentage": percentage}


def fake_cf(argv):
    command = tuple(argv[:3])
    parser = argparse.ArgumentParser()
    parser.add_argument("--worker", required=True, choices=["example"])
    if command == ("workers", "versions", "create"):
        parser.add_argument("--prebuilt", action="store_true", required=True)
        parser.add_argument("--secrets-file", type=Path, required=True)
        parser.add_argument("--message", required=True)
        parser.add_argument("--tag", required=True)
        args = parser.parse_args(argv[3:])
        assert Path.cwd().samefile(os.environ["FAKE_BUILD_ROOT"])
        config = json.loads((WORKER_OUTPUT / "worker.config.json").read_text())
        assert config["name"] == args.worker
        assert config["manifest"]["mainModule"] == "index.js"
        assert (WORKER_OUTPUT / "bundle/index.js").read_text() == "export default {};"
        assets = WORKER_OUTPUT / "assets"
        assert (assets / "sitemap.xml").read_bytes() == SITEMAP.replace(SITE.encode(), os.environ["FAKE_SITE"].encode())
        assert (assets / "opengraph-image.png").read_bytes() == IMAGE
        assert (assets / CHUNK.lstrip("/")).read_bytes() == SCRIPT
        assert (assets / "meet" / SLUG / "opengraph-image.png").read_bytes() == IMAGE
        assert (assets / "_headers").read_text() == "/hello\n  Cache-Control: no-cache\n"
        assert args.secrets_file.read_text().strip() == 'PROXY_SHARED_SECRET=${PROXY_SHARED_SECRET}'
        assert args.tag == SHA[:7]
        assert args.message.startswith(f"{args.tag} ") and args.message != args.tag
        upload = Path(os.environ["FAKE_UPLOAD"])
        def version_record(version_id, tag, message):
            return {"id": version_id, "annotations": {"workers/tag": tag, "workers/message": message}}

        versions = [
            version_record(OLD, args.tag, "Earlier attempt for the same commit"),
            version_record(os.environ["FAKE_UPLOAD_ID"], args.tag, args.message),
        ]
        if os.environ["FAKE_UPLOAD_AMBIGUOUS"] == "1":
            versions.append(version_record(OLD, args.tag, args.message))
        upload.write_text(json.dumps(versions))
        return

    state = Path(os.environ["FAKE_STATE"])
    deployments = json.loads(state.read_text())
    if command == ("workers", "versions", "list"):
        parser.add_argument("--per-page", required=True, type=int, choices=[100])
        parser.parse_args(argv[3:])
        print(Path(os.environ["FAKE_UPLOAD"]).read_text())
        return

    if command == ("workers", "deployments", "list"):
        parser.parse_args(argv[3:])
        print(json.dumps({"deployments": deployments}))
        return

    assert command == ("workers", "deployments", "create"), argv
    parser.add_argument("--body", type=json.loads, required=True)
    parser.add_argument("--bypass-deployment-checks", action="store_true")
    args = parser.parse_args(argv[3:])
    assert args.body["strategy"] == "percentage"
    assert args.body["annotations"]["workers/message"]
    versions = args.body["versions"]
    if args.bypass_deployment_checks:
        assert versions == [version(OLD, 100)]
    deployment = {"versions": versions}
    deployments.insert(0, deployment)
    state.write_text(json.dumps(deployments))
    print(json.dumps(deployment))


class CandidateCheck(unittest.TestCase):
    def rollout(self, scenario, promoted):
        upload_rejected = scenario in ("invalid-upload-id", "previous-upload-id", "ambiguous-upload-id")
        calls = []
        request_headers = []
        statuses = {}
        noindex = scenario not in ("normal", "html-header-noindex")
        smoke_fails = scenario == "post-promotion-smoke-fails"
        api_connected = scenario != "no-api" and not smoke_fails
        site = SITE if api_connected else "http://localhost:3000"
        sitemap = SITEMAP.replace(SITE.encode(), site.encode())
        initial = {"versions": [version(OLD, 100)]}
        staged = {"versions": [version(OLD, 100), version(NEW, 0)]}
        promoted_deployment = {"versions": [version(NEW, 100)]}

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_GET(self):
                if smoke_fails and self.headers.get("Cloudflare-Workers-Version-Overrides") is None:
                    return self.do_smoke_get()
                calls.append(self.path)
                request_headers.append((
                    self.headers.get("User-Agent"),
                    self.headers.get("Cloudflare-Workers-Version-Overrides"),
                ))
                if json.loads(state.read_text())[0] != staged:
                    return self.finish_probe(409)
                if scenario == "redirect":
                    return self.finish_probe(301, location="/should-never-follow")
                if scenario == "persistent" or (scenario == "recovers" and len(calls) in (2, 3)):
                    return self.finish_probe(404)
                if scenario == "wrong-version" or (scenario == "recovers" and len(calls) == 1):
                    return self.finish_probe(200, version=OLD)
                if scenario == "interleaved-versions":
                    if ((self.path == "/sitemap.xml" and calls.count(self.path) > 1)
                            or (self.path == "/opengraph-image" and calls.count(self.path) == 1)):
                        return self.finish_probe(200, version=OLD)
                if self.path == "/sitemap.xml":
                    body = b"wrong" if scenario == "wrong-hash" else sitemap
                    return self.finish_probe(200, body, "application/xml", noindex_header=noindex)
                if self.path in ("/opengraph-image", f"{PAIR}/opengraph-image"):
                    return self.finish_probe(200, IMAGE, "image/png", noindex_header=noindex)
                if self.path == CHUNK:
                    cache = "public, max-age=0, must-revalidate" if scenario == "chunk-revalidate" else IMMUTABLE
                    return self.finish_probe(200, SCRIPT, "text/javascript", cache=cache)
                if self.path.startswith("/_next/static/banbanyeok-candidate-missing-"):
                    return self.finish_probe(404, cache=IMMUTABLE if scenario == "cached-404" else "no-store")
                if self.path == f"/result{LINK}":
                    marker = "" if scenario == "bad-recommend" else '<button data-early-result-click="details">'
                    body = f'<html lang="ko"><head><title>반반역</title></head><body><main>{marker}</main></body></html>'
                    return self.finish_probe(200, body.encode(), "text/html; charset=utf-8")
                if self.path == f"/s/og{LINK}":
                    cache = "public, max-age=60" if scenario == "og-fallback" else "public, max-age=86400, s-maxage=86400"
                    return self.finish_probe(200, PNG, "image/png", cache=cache)
                if self.path == "/api/healthz":
                    if not api_connected:
                        return self.finish_probe(503, b'{"code":"UPSTREAM_NOT_CONFIGURED"}', "application/problem+json")
                    return self.finish_probe(200 if scenario != "bad-api" else 503, b"ok")
                if self.path not in ("/", PAIR):
                    return self.finish_probe(404)
                if self.path == "/":
                    title, content = "반반역", '<h1 id="home-title">우리 어디서 만나면 딱 반반일까?</h1>'
                else:
                    title = "강남역·홍대입구역 중간 만날 곳 추천 3곳 | 반반역"
                    content = '<h1>강남역·홍대입구역 중간 만날 곳 추천</h1><ol aria-label="추천 후보"><li>사당</li></ol>'
                canonical = site + self.path
                if self.path == PAIR and scenario == "html-canonical":
                    canonical = SITE + "/meet/aaa-bbb"
                title_tag = f"<title>{title}</title>"
                svg = '<svg><svg/><svg><title>접근성 아이콘</title></svg></svg>'
                if self.path == PAIR and scenario == "html-svg-title-only":
                    title_tag = ""
                    svg = f"<svg><title>{title}</title></svg>"
                robots = '<meta name="robots" content="noindex, nofollow">' if noindex else ""
                if self.path == PAIR and scenario == "html-robots":
                    robots = ""
                if self.path == PAIR and scenario == "html-500":
                    return self.finish_probe(500)
                if self.path == PAIR and scenario == "html-redirect":
                    return self.finish_probe(301, location="/should-never-follow")
                if ((self.path == PAIR and scenario == "html-empty")
                        or (self.path == "/" and scenario == "html-home-empty")):
                    content = "<main>Unexpected page</main>"
                if self.path == PAIR and scenario == "html-unparseable-link":
                    content += '<a href="https://[">외부</a>'
                if self.path == PAIR and scenario == "html-title":
                    title_tag = "<title>Unexpected page</title>"
                version = OLD if self.path == PAIR and (
                    scenario == "html-old" or (scenario == "recovers" and calls.count(PAIR) == 1)
                ) else NEW
                mime = "application/json" if self.path == PAIR and scenario == "html-mime" else "text/html; charset=utf-8"
                body = f'<html lang="ko"><head>{title_tag}<link rel="canonical" href="{canonical}">{robots}</head><body>{svg}{content}</body></html>'
                return self.finish_probe(200, body.encode(), mime, version=version,
                                         noindex_header=self.path == PAIR and scenario == "html-header-noindex")

            def do_smoke_get(self):
                if self.path == "/privacy":
                    status = 503 if json.loads(state.read_text())[0] == promoted_deployment else 409
                    return self.finish_probe(status)
                if self.path == "/sitemap.xml":
                    return self.finish_probe(200, sitemap, "application/xml")
                if self.path == "/robots.txt":
                    return self.finish_probe(200, b"User-agent: *\nDisallow: /\n")
                if self.path == "/api/healthz":
                    return self.finish_probe(503, b'{"code":"UPSTREAM_NOT_CONFIGURED"}', "application/problem+json")
                if self.path == "/favicon.ico":
                    return self.finish_probe(200, IMAGE, "image/x-icon")
                if self.path == "/manifest.webmanifest":
                    manifest = {"display": "standalone", "start_url": "/", "icons": [{"src": "/apple.png"}]}
                    return self.finish_probe(200, json.dumps(manifest).encode(), "application/manifest+json")
                if self.path == "/apple.png" or "opengraph-image" in self.path:
                    return self.finish_probe(200, IMAGE, "image/png")
                og = f"{PAIR}/opengraph-image" if self.path == PAIR else "/opengraph-image"
                body = (
                    '<html lang="ko"><h1>만날</h1><meta name="robots" content="noindex">'
                    f'<meta property="og:image" content="https://example.invalid{og}?v=1234abcd">'
                    f'<meta name="naver-site-verification" content="{"a" * 40}">'
                    '<link rel="apple-touch-icon" href="/apple.png">'
                )
                return self.finish_probe(200, body.encode(), "text/html", smoke=True)

            def finish_probe(self, status, body=b"", mime="text/plain", version=NEW, location=None, noindex_header=False,
                             cache=None, smoke=False):
                statuses.setdefault(self.path, []).append(status)
                self.send_response(status)
                self.send_header("Content-Type", mime)
                if cache is not None:
                    self.send_header("Cache-Control", cache)
                self.send_header("X-Banbanyeok-Worker-Version", version)
                self.send_header("CF-Ray", "0123456789abcdef-IAD")
                if noindex_header:
                    self.send_header("X-Robots-Tag", "noindex")
                if location is not None:
                    self.send_header("Location", location)
                if smoke:
                    self.send_header("Content-Security-Policy", "default-src 'self'")
                    self.send_header("X-Content-Type-Options", "nosniff")
                    self.send_header("Referrer-Policy", "same-origin")
                    self.send_header("X-Frame-Options", "DENY")
                self.end_headers()
                self.wfile.write(body)

        with tempfile.TemporaryDirectory() as temporary, ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
            root = Path(temporary)
            (root / "scripts").symlink_to(SCRIPTS, target_is_directory=True)
            bundle = WORKER_OUTPUT / "bundle"
            assets = WORKER_OUTPUT / "assets"
            (root / bundle).mkdir(parents=True)
            (root / bundle / "index.js").write_text("export default {};")
            (root / assets / "meet" / SLUG).mkdir(parents=True)
            (root / assets / "sitemap.xml").write_bytes(sitemap)
            (root / assets / "opengraph-image.png").write_bytes(IMAGE)
            (root / assets / "_next" / "static" / "chunks").mkdir(parents=True)
            (root / assets / CHUNK.lstrip("/")).write_bytes(SCRIPT)
            (root / assets / "meet" / SLUG / "opengraph-image.png").write_bytes(IMAGE)
            (root / assets / "_headers").write_text("/hello\n  Cache-Control: no-cache\n")
            (root / BUILD_OUTPUT / "config.json").write_text(json.dumps({
                "producer": {"name": "@cloudflare/vite-plugin", "version": "2.0.0-rc.3"},
                "buildContext": {"isPreview": False, "mode": "production"},
            }))
            (root / WORKER_OUTPUT / "worker.config.json").write_text(json.dumps({
                "name": "example",
                "manifest": {"type": "partial", "mainModule": "index.js", "modules": {}},
            }))
            (root / "cloudflare.config.ts").write_text('export default {worker: {name: "example"}};')
            script = root / "fake-cf"
            script.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{Path(__file__).resolve()}" --fake-cf "$@"\n')
            script.chmod(0o700)
            python = root / "python3"
            python.write_text(f'#!/bin/sh\nexec "{sys.executable}" "$@" --interval .05 --max-wait .5\n')
            python.chmod(0o700)
            state = root / "state"
            state.write_text(json.dumps([initial]))
            upload = root / "upload"
            env = {
                "PATH": str(root) + os.pathsep + os.environ["PATH"],
                "CF_BIN": str(script),
                "PREVIOUS_VERSION": OLD,
                "PROXY_SHARED_SECRET": "synthetic",
                "GITHUB_SHA": SHA,
                "SITE_URL": site if api_connected else "",
                "SITE_NOINDEX": "1" if noindex else "",
                "SERVER_ORIGIN": SITE if api_connected else "",
                "BASE_URL": f"http://127.0.0.1:{server.server_port}",
                "FAKE_BUILD_ROOT": str(root),
                "FAKE_SITE": site,
                "FAKE_STATE": str(state),
                "FAKE_UPLOAD": str(upload),
                "FAKE_UPLOAD_ID": {"invalid-upload-id": "not-a-uuid", "previous-upload-id": OLD}.get(scenario, NEW),
                "FAKE_UPLOAD_AMBIGUOUS": str(int(scenario == "ambiguous-upload-id")),
                "RETRY_SLEEP": "0",
            }
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                result = subprocess.run(
                    ["bash", str(SCRIPTS / "deploy-worker-candidate.sh")], cwd=root, env=env,
                    capture_output=True, text=True, timeout=6,
                )
                self.assertTrue(upload.exists(), result.stdout + result.stderr)
                self.assertEqual(result.returncode == 0, promoted, result.stdout + result.stderr)
                if upload_rejected:
                    self.assertIn("새 Worker 버전 UUID를 확인하지 못했습니다", result.stderr)
                    self.assertEqual(calls, [])
                    self.assertEqual(json.loads(state.read_text()), [initial])
                    return
                self.assertTrue(request_headers, result.stdout + result.stderr)
                self.assertEqual(set(request_headers), {(USER_AGENT, f'example="{NEW}"')})
                stages = json.loads(state.read_text())
                if promoted:
                    self.assertEqual(stages, [promoted_deployment, staged, initial])
                    self.assertTrue(set((*ASSETS_AND_API, "/", PAIR)).issubset(calls))
                    self.assertEqual(set(RENDERED).issubset(calls), api_connected)
                    if scenario == "recovers":
                        self.assertEqual(calls.count("/sitemap.xml"), 2)
                        self.assertEqual(calls.count(PAIR), 2)
                    if scenario == "interleaved-versions":
                        self.assertEqual(calls.count("/sitemap.xml"), 1)
                        self.assertEqual(calls.count("/opengraph-image"), 2)
                        self.assertIn(f"응답 버전 {OLD}, CF-Ray 0123456789abcdef-IAD", result.stdout)
                else:
                    self.assertEqual(stages, [staged, initial])
                    self.assertNotIn("/should-never-follow", calls)
                    culprit = {"bad-recommend": RENDERED[0], "og-fallback": RENDERED[1], "chunk-revalidate": CHUNK}
                    if scenario in culprit:
                        self.assertIn(culprit[scenario], calls)
                        self.assertTrue(all(200 in statuses.get(path, []) for path in ASSETS_AND_API if path != CHUNK))
                    if scenario.startswith("html-"):
                        self.assertTrue(all(200 in statuses.get(path, []) for path in ASSETS_AND_API))
                        self.assertIn("/" if scenario == "html-home-empty" else PAIR, calls)
                if smoke_fails:
                    smoke = subprocess.run(
                        ["bash", str(SCRIPTS / "smoke-deploy.sh")],
                        cwd=root, env=env, capture_output=True, text=True, timeout=10,
                    )
                    self.assertEqual(smoke.returncode, 1, smoke.stdout + smoke.stderr)
                    self.assertEqual([line for line in smoke.stdout.splitlines() if line.startswith("FAIL")],
                                     ["FAIL /privacy status=503"], smoke.stdout)
                if not promoted or smoke_fails:
                    rollback_root = root / "rollback"
                    rollback_root.mkdir()
                    (rollback_root / "cloudflare.config.ts").symlink_to(root / "cloudflare.config.ts")
                    restore = subprocess.run(
                        ["bash", str(SCRIPTS / "worker-version.sh"), "rollback", env["PREVIOUS_VERSION"]],
                        cwd=rollback_root, env=env, capture_output=True, text=True, timeout=5,
                    )
                    self.assertEqual(restore.returncode, 0, restore.stdout + restore.stderr)
                    self.assertEqual(json.loads(state.read_text()), [initial, *stages])
            finally:
                server.shutdown()
                thread.join()

    def test_healthy_indexable_html_promotes(self):
        self.rollout("normal", True)

    def test_unparseable_link_does_not_block_html_check(self):
        self.rollout("html-unparseable-link", True)

    def test_noindex_without_site_url_or_api_still_promotes(self):
        self.rollout("no-api", True)

    def test_failed_post_promotion_smoke_restores_previous_version(self):
        self.rollout("post-promotion-smoke-fails", True)

    def test_invalid_upload_id_leaves_previous_version_active(self):
        self.rollout("invalid-upload-id", False)

    def test_previous_or_ambiguous_upload_id_leaves_previous_version_active(self):
        for scenario in ("previous-upload-id", "ambiguous-upload-id"):
            with self.subTest(scenario=scenario):
                self.rollout(scenario, promoted=False)

    def test_bad_html_does_not_promote_even_when_assets_and_api_are_healthy(self):
        for scenario in ("html-500", "html-old", "html-empty", "html-home-empty", "html-title", "html-canonical",
                         "html-svg-title-only", "html-mime", "html-robots", "html-header-noindex", "html-redirect"):
            with self.subTest(scenario=scenario):
                self.rollout(scenario, False)

    def test_interleaved_version_routing_keeps_completed_checks(self):
        self.rollout("interleaved-versions", True)

    def test_transient_404_and_ignored_override_recover(self):
        self.rollout("recovers", True)

    def test_broken_rendering_or_chunk_cache_does_not_promote(self):
        for scenario in ("bad-recommend", "og-fallback", "cached-404", "chunk-revalidate"):
            with self.subTest(scenario=scenario):
                self.rollout(scenario, False)

    def test_persistent_404_wrong_version_redirect_hash_and_api_do_not_promote(self):
        for scenario in ("persistent", "wrong-version", "redirect", "wrong-hash", "bad-api"):
            with self.subTest(scenario=scenario):
                self.rollout(scenario, False)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--fake-cf"]:
        fake_cf(sys.argv[2:])
    else:
        unittest.main(verbosity=2)
