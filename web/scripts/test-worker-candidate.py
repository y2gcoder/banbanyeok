"""Exercise upload, 0% staging, HTTP checks, promotion and rollback without Cloudflare."""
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
FAKE_WRANGLER = r'''#!/usr/bin/env bash
set -euo pipefail
case "$1 $2" in
  "versions upload")
    [[ "$PWD" != "$FAKE_BUILD_ROOT" && ! -e .cloudflare/output ]]
    [[ "${@: -2}" == "--config wrangler.json" ]]
    jq -e '.name == "example" and .main == "bundle/index.js" and .base_dir == "bundle" and
      .no_bundle and .assets.directory == "assets" and .version_metadata.binding == "CF_VERSION_METADATA"' wrangler.json >/dev/null
    cmp bundle/index.js "$FAKE_BUILD_ROOT/.cloudflare/output/v1/workers/default/bundle/index.js"
    cmp assets/sitemap.xml "$FAKE_BUILD_ROOT/.cloudflare/output/v1/workers/default/assets/sitemap.xml"
    cmp assets/_headers "$FAKE_BUILD_ROOT/.cloudflare/output/v1/workers/default/assets/_headers"
    [[ "$3" == "--secrets-file" && "$(cat "$4")" == 'PROXY_SHARED_SECRET=${PROXY_SHARED_SECRET}' ]]
    printf '{"type":"version-upload","version_id":"%s"}\n' "$FAKE_NEW" > "$WRANGLER_OUTPUT_FILE_PATH"
    ;;
  "versions deploy")
    [[ "$PWD" != "$FAKE_BUILD_ROOT" && ! -e .cloudflare/output ]]
    [[ "${@: -2}" == "--config wrangler.json" ]]
    printf '%s %s\n' "$3" "$4" >> "$FAKE_LOG"
    if [[ "$4" == "$FAKE_NEW@0" ]]; then
      printf '{"versions":[{"version_id":"%s","percentage":100},{"version_id":"%s","percentage":0}]}' "$FAKE_OLD" "$FAKE_NEW" > "$FAKE_STATE"
    else
      printf '{"versions":[{"version_id":"%s","percentage":100}]}' "$FAKE_NEW" > "$FAKE_STATE"
    fi
    ;;
  "deployments status") cat "$FAKE_STATE";;
  "rollback "*)
    printf '{"versions":[{"version_id":"%s","percentage":100}]}' "$2" > "$FAKE_STATE"
    ;;
  *) exit 2;;
esac
'''


class CandidateCheck(unittest.TestCase):
    def rollout(self, scenario, promoted):
        calls = []
        request_headers = []
        statuses = {}
        noindex = scenario not in ("normal", "html-header-noindex")
        api_connected = scenario != "no-api"
        site = SITE if api_connected else "http://localhost:3000"
        sitemap = SITEMAP.replace(SITE.encode(), site.encode())

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_GET(self):
                calls.append(self.path)
                request_headers.append((
                    self.headers.get("User-Agent"),
                    self.headers.get("Cloudflare-Workers-Version-Overrides"),
                ))
                if scenario == "redirect":
                    return self.finish_probe(301, location="/should-never-follow")
                if scenario == "persistent" or (scenario == "recovers" and len(calls) in (2, 3)):
                    return self.finish_probe(404)
                if scenario == "wrong-version" or (scenario == "recovers" and len(calls) == 1):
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

            def finish_probe(self, status, body=b"", mime="text/plain", version=NEW, location=None, noindex_header=False,
                             cache=None):
                statuses.setdefault(self.path, []).append(status)
                self.send_response(status)
                self.send_header("Content-Type", mime)
                if cache is not None:
                    self.send_header("Cache-Control", cache)
                self.send_header("X-Banbanyeok-Worker-Version", version)
                if noindex_header:
                    self.send_header("X-Robots-Tag", "noindex")
                if location is not None:
                    self.send_header("Location", location)
                self.end_headers()
                self.wfile.write(body)

        with tempfile.TemporaryDirectory() as temporary, ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
            root = Path(temporary)
            (root / "scripts").symlink_to(SCRIPTS, target_is_directory=True)
            output = Path(".cloudflare/output/v1/workers/default")
            bundle = output / "bundle"
            assets = output / "assets"
            (root / bundle).mkdir(parents=True)
            (root / bundle / "index.js").write_text("export default {};")
            (root / assets / "meet" / SLUG).mkdir(parents=True)
            (root / assets / "sitemap.xml").write_bytes(sitemap)
            (root / assets / "opengraph-image.png").write_bytes(IMAGE)
            (root / assets / "_next" / "static" / "chunks").mkdir(parents=True)
            (root / assets / CHUNK.lstrip("/")).write_bytes(SCRIPT)
            (root / assets / "meet" / SLUG / "opengraph-image.png").write_bytes(IMAGE)
            (root / assets / "_headers").write_text("/hello\n  Cache-Control: no-cache\n")
            (root / "wrangler.json").write_text(json.dumps({
                "name": "example",
                "main": str(bundle / "index.js"),
                "base_dir": str(bundle),
                "no_bundle": True,
                "assets": {"directory": str(assets)},
                "version_metadata": {"binding": "CF_VERSION_METADATA"},
            }))
            script = root / "fake-wrangler"
            script.write_text(FAKE_WRANGLER)
            script.chmod(0o700)
            python = root / "python3"
            python.write_text(f'#!/bin/sh\nexec "{sys.executable}" "$@" --interval .05 --max-wait .5\n')
            python.chmod(0o700)
            state = root / "state"
            log = root / "deploy.log"
            env = {
                "PATH": str(root) + os.pathsep + os.environ["PATH"],
                "WRANGLER_BIN": str(script),
                "WRANGLER": str(script),
                "PREVIOUS_VERSION": OLD,
                "PROXY_SHARED_SECRET": "synthetic",
                "GITHUB_SHA": "1234567",
                "SITE_URL": site if api_connected else "",
                "SITE_NOINDEX": "1" if noindex else "",
                "SERVER_ORIGIN": SITE if api_connected else "",
                "BASE_URL": f"http://127.0.0.1:{server.server_port}",
                "FAKE_BUILD_ROOT": str(root),
                "FAKE_OLD": OLD,
                "FAKE_NEW": NEW,
                "FAKE_STATE": str(state),
                "FAKE_LOG": str(log),
                "RETRY_SLEEP": "0",
            }
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                result = subprocess.run(
                    ["bash", str(SCRIPTS / "deploy-worker-candidate.sh")], cwd=root, env=env,
                    capture_output=True, text=True, timeout=6,
                )
                self.assertTrue(request_headers, result.stdout + result.stderr)
                self.assertEqual(set(request_headers), {(USER_AGENT, f'example="{NEW}"')})
                self.assertEqual(result.returncode == 0, promoted, result.stdout + result.stderr)
                stages = log.read_text().splitlines()
                self.assertEqual(stages[0], f"{OLD}@100 {NEW}@0")
                if promoted:
                    self.assertEqual(stages[1].split()[0], f"{NEW}@100")
                    self.assertTrue(set((*ASSETS_AND_API, "/", PAIR)).issubset(calls))
                    self.assertEqual(set(RENDERED).issubset(calls), api_connected)
                    if scenario == "recovers":
                        self.assertGreaterEqual(calls.count("/sitemap.xml"), 5)
                        self.assertGreaterEqual(calls.count(PAIR), 2)
                else:
                    self.assertEqual(len(stages), 1)
                    self.assertNotIn("/should-never-follow", calls)
                    culprit = {"bad-recommend": RENDERED[0], "og-fallback": RENDERED[1], "chunk-revalidate": CHUNK}
                    if scenario in culprit:
                        self.assertIn(culprit[scenario], calls)
                        self.assertTrue(all(200 in statuses.get(path, []) for path in ASSETS_AND_API if path != CHUNK))
                    if scenario.startswith("html-"):
                        self.assertTrue(all(200 in statuses.get(path, []) for path in ASSETS_AND_API))
                        self.assertIn("/" if scenario == "html-home-empty" else PAIR, calls)
                    restore = subprocess.run(
                        ["bash", str(SCRIPTS / "worker-version.sh"), "rollback", OLD],
                        cwd=root, env=env, capture_output=True, text=True, timeout=5,
                    )
                    self.assertEqual(restore.returncode, 0, restore.stdout + restore.stderr)
                    self.assertEqual(json.loads(state.read_text())["versions"], [{"version_id": OLD, "percentage": 100}])
            finally:
                server.shutdown()
                thread.join()

    def test_healthy_indexable_html_promotes(self):
        self.rollout("normal", True)

    def test_unparseable_link_does_not_block_html_check(self):
        self.rollout("html-unparseable-link", True)

    def test_noindex_without_site_url_or_api_still_promotes(self):
        self.rollout("no-api", True)

    def test_bad_html_does_not_promote_even_when_assets_and_api_are_healthy(self):
        for scenario in ("html-500", "html-old", "html-empty", "html-home-empty", "html-title", "html-canonical",
                         "html-svg-title-only", "html-mime", "html-robots", "html-header-noindex", "html-redirect"):
            with self.subTest(scenario=scenario):
                self.rollout(scenario, False)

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
    unittest.main(verbosity=2)
