"""Validate the 0%-traffic Worker, its rendered pages and assets, without redirects or API writes."""
import argparse
import hashlib
from io import TextIOWrapper
from pathlib import Path
import re
import signal
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.etree import ElementTree

from seo_html import SeoTags, blocks_indexing


class PageTags(SeoTags):
    def __init__(self):
        super().__init__()
        self.titles = []
        self.title_parts = None
        self.svg_depth = 0
        self.home_heading = False
        self.pair_results = False

    def handle_starttag(self, tag, attrs):
        if tag == "svg":
            self.svg_depth += 1
        if self.svg_depth:
            return
        super().handle_starttag(tag, attrs)
        attributes = dict(attrs)
        if tag == "title":
            self.title_parts = []
        if tag == "h1" and attributes.get("id") == "home-title":
            self.home_heading = True
        if tag == "ol" and attributes.get("aria-label") == "추천 후보":
            self.pair_results = True

    def handle_data(self, data):
        if not self.svg_depth and self.title_parts is not None:
            self.title_parts.append(data)

    def handle_endtag(self, tag):
        if self.svg_depth:
            if tag == "svg":
                self.svg_depth -= 1
            return
        super().handle_endtag(tag)
        if tag == "title" and self.title_parts is not None:
            self.titles.append(" ".join("".join(self.title_parts).split()))
            self.title_parts = None


IMMUTABLE = "public, max-age=31536000, immutable"
LINK_CARD_CACHE = "public, max-age=86400, s-maxage=86400"
RESULT_RENDERED = b'data-early-result-click="details"'


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class Pending(Exception):
    pass


class Invalid(Exception):
    pass


def check_html(response, path, site, noindex):
    if response.headers.get_content_type() != "text/html":
        raise Invalid(f"{path}: HTML 콘텐츠 형식이 아닙니다")
    tags = PageTags()
    with TextIOWrapper(response, encoding="utf-8") as stream:
        while chunk := stream.read(16 * 1024):
            tags.feed(chunk)
    tags.close()
    expected = {site + path}
    if path == "/":
        expected.add(site)
        title_ok = tags.titles == ["반반역"] and tags.home_heading
    else:
        title_ok = (
            len(tags.titles) == 1 and tags.pair_results
            and re.fullmatch(r".+ 중간 만날 곳 추천 [1-9][0-9]*곳 \| 반반역", tags.titles[0])
        )
    if not title_ok:
        raise Invalid(f"{path}: 기대 페이지의 제목 또는 본문을 찾지 못했습니다")
    if len(tags.canonicals) != 1 or tags.canonicals[0] not in expected:
        raise Invalid(f"{path}: 정식 canonical 불일치")
    if tags.noindex != noindex or (not noindex and any(
        blocks_indexing(value) for value in response.headers.get_all("X-Robots-Tag", [])
    )):
        raise Invalid(f"{path}: HTML 색인 설정 불일치")


def validate(args):
    opener = build_opener(NoRedirect())
    sitemap = args.assets / "sitemap.xml"
    ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
    urls = (urlsplit(node.text or "") for node in ElementTree.parse(sitemap).iter(f"{ns}loc"))
    pair = next((url for url in urls if re.fullmatch(r"/meet/[a-z0-9]{3}-[a-z0-9]{3}", url.path)), None)
    if not pair or pair.scheme not in ("http", "https") or not pair.netloc:
        raise Invalid("빌드 사이트맵에 대표 조합의 절대 주소가 없습니다")
    site = f"{pair.scheme}://{pair.netloc}"
    if args.site_url is not None and site != args.site_url.rstrip("/"):
        raise Invalid("빌드 사이트맵의 출처가 SITE_URL과 다릅니다")

    assets = (
        ("/sitemap.xml", sitemap, "application/xml"),
        ("/opengraph-image", args.assets / "opengraph-image.png", "image/png"),
        (f"{pair.path}/opengraph-image", args.assets / f"{pair.path.lstrip('/')}/opengraph-image.png", "image/png"),
    )
    pending = [(path, file.read_bytes(), mime, None) for path, file, mime in assets]
    chunk = next(iter(sorted((args.assets / "_next" / "static").rglob("*.js"))), None)
    if chunk is None:
        raise Invalid("빌드에 /_next/static 청크가 없습니다")
    chunk_path = "/" + chunk.relative_to(args.assets).as_posix()
    missing_chunk = f"/_next/static/banbanyeok-candidate-missing-{args.version}.js"
    first, second = pair.path.removeprefix("/meet/").split("-")
    pending.extend((
        ("/api/healthz", None, None, None),
        (chunk_path, chunk.read_bytes(), "text/javascript", "chunk"),
        (missing_chunk, None, None, "missing"),
        ("/", None, None, None),
        (pair.path, None, None, None),
    ))
    if args.api_connected:
        link = f"?v=1&o={first}.{second}&m=f"
        pending.extend((
            (f"/result{link}", None, None, "result"),
            (f"/s/og{link}", None, None, "link-card"),
        ))
    headers = {
        "User-Agent": "banbanyeok-worker-candidate/1",
        "Cloudflare-Workers-Version-Overrides": f'{args.worker}="{args.version}"',
        "Cache-Control": "no-cache",
        "Accept-Encoding": "identity",
    }
    deadline = time.monotonic() + args.max_wait

    def check(path, content=None, mime=None, kind=None):
        left = deadline - time.monotonic()
        if left <= 0:
            raise Invalid("후보 확인 시간 초과")
        try:
            response = opener.open(Request(args.base.rstrip("/") + path, headers=headers), timeout=min(left, 4))
        except HTTPError as error:
            response = error
        except (URLError, TimeoutError) as error:
            raise Pending(f"{path}: 연결 대기") from error
        with response:
            status = response.code
            version = response.headers.get("X-Banbanyeok-Worker-Version")
            cache = response.headers.get("Cache-Control", "")
            if kind != "missing":
                if status in (404, 502, 504):
                    raise Pending(f"{path}: HTTP {status}")
                if status not in (200, 503):
                    raise Invalid(f"{path}: 예상하지 못한 HTTP {status}")
            if version != args.version:
                observed = version if re.fullmatch(r"[0-9a-f-]{36}", version or "") else "없음"
                ray = response.headers.get("CF-Ray", "")
                edge = f", CF-Ray {ray}" if re.fullmatch(r"[0-9a-fA-F]+-[A-Z0-9]{3,4}", ray) else ""
                raise Pending(f"{path}: 후보 버전 대기 (HTTP {status}, 응답 버전 {observed}{edge})")
            if kind == "missing":
                if status != 404:
                    raise Pending(f"{path}: 후보의 404 아직 확인되지 않음 (HTTP {status})")
                if "no-store" not in cache or "immutable" in cache:
                    raise Invalid(f"{path}: 없는 청크의 404가 캐시됩니다 ({cache})")
                return
            if kind == "chunk":
                if status != 200 or response.headers.get_content_type() != mime or cache != IMMUTABLE:
                    raise Invalid(f"{path}: 청크가 1년 캐시 JS로 나오지 않습니다 (HTTP {status}, {cache})")
                if hashlib.sha256(response.read(len(content) + 1)).digest() != hashlib.sha256(content).digest():
                    raise Invalid(f"{path}: 빌드 파일과 SHA-256 불일치")
            elif kind == "result":
                if status != 200 or response.headers.get_content_type() != "text/html":
                    raise Pending(f"{path}: 결과 화면 대기 (HTTP {status})")
                if RESULT_RENDERED not in response.read():
                    raise Pending(f"{path}: 서버가 그린 추천 결과가 아직 없습니다")
            elif kind == "link-card":
                if status != 200 or response.headers.get_content_type() != "image/png":
                    raise Invalid(f"{path}: 동적 OG가 PNG가 아닙니다 (HTTP {status})")
                if response.read(8) != b"\x89PNG\r\n\x1a\n":
                    raise Invalid(f"{path}: 동적 OG 본문이 PNG가 아닙니다")
                if cache != LINK_CARD_CACHE:
                    raise Pending(f"{path}: 링크 그림 대신 기본 그림 ({cache})")
            elif content is not None:
                if status != 200 or response.headers.get_content_type() != mime:
                    raise Invalid(f"{path}: 상태 또는 콘텐츠 형식 불일치 (HTTP {status})")
                if hashlib.sha256(response.read(len(content) + 1)).digest() != hashlib.sha256(content).digest():
                    raise Invalid(f"{path}: 빌드 파일과 SHA-256 불일치")
                if any(blocks_indexing(value) for value in response.headers.get_all("X-Robots-Tag", [])) != args.noindex:
                    raise Invalid(f"{path}: 색인 설정 불일치")
            elif path == "/api/healthz":
                body = response.read(4096)
                if args.api_connected:
                    if status != 200 or body.strip() != b"ok":
                        raise Pending(f"{path}: 서버 정상 응답 대기 (HTTP {status})")
                elif status != 503 or b"UPSTREAM_NOT_CONFIGURED" not in body:
                    raise Invalid(f"{path}: API 미연결 상태 불일치 (HTTP {status})")
            elif status == 200:
                check_html(response, path, site, args.noindex)
            else:
                raise Invalid(f"{path}: HTML 응답 HTTP {status}")

    while pending:
        remaining = []
        for probe in pending:
            try:
                check(*probe)
            except Pending as error:
                remaining.append(probe)
                print(f"대기 {error}", flush=True)
        pending = remaining
        if pending:
            if time.monotonic() + args.interval >= deadline:
                paths = ", ".join(path for path, *_ in pending)
                raise Invalid(f"후보 준비 시간 초과 ({paths})")
            time.sleep(args.interval)

    rendered = "·결과 화면·공유 OG" if args.api_connected else ""
    print(f"ok 후보 {args.version}: 사이트맵·기본/조합 OG·청크 캐시·API·홈/조합 HTML{rendered} 확인")


def exceeded(_signum, _frame):
    raise Invalid("후보 확인 시간 초과")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base")
    parser.add_argument("worker")
    parser.add_argument("version")
    parser.add_argument("assets", type=Path)
    parser.add_argument("--site-url", help="빌드 SITE_URL이 설정됐을 때 기대하는 정식 출처")
    parser.add_argument("--api-connected", action="store_true")
    parser.add_argument("--noindex", action="store_true")
    parser.add_argument("--interval", type=float, default=3)
    parser.add_argument("--max-wait", type=float, default=90)
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z0-9-]+", args.worker) or not re.fullmatch(r"[0-9a-f-]{36}", args.version):
        parser.error("Worker 이름과 후보 버전 ID가 필요합니다")
    if args.interval <= 0 or args.max_wait <= 0:
        parser.error("후보 확인 시간과 간격은 양수여야 합니다")
    signal.signal(signal.SIGALRM, exceeded)
    signal.setitimer(signal.ITIMER_REAL, args.max_wait)
    try:
        validate(args)
    except (Invalid, OSError, ValueError, ElementTree.ParseError) as error:
        parser.exit(1, f"FAIL {error}\n")
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)


if __name__ == "__main__":
    main()
