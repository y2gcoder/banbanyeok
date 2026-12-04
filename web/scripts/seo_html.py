"""Read server-rendered SEO tags with an HTML parser."""
from html.parser import HTMLParser
import re
from urllib.parse import urljoin, urlsplit

LEADING_SLASHES = re.compile(r"(?:[a-z][a-z0-9+.-]*:)?(/*)", re.I)


def robots_directives(value):
    return set(re.split(r"[,\s:]+", value.lower()))


def blocks_indexing(value):
    return bool({"noindex", "none"} & robots_directives(value))


def link_target(page_url, href):
    """Absolute destination of an href, or None where a browser (WHATWG URL) may resolve it differently."""
    href = href.strip()
    # Browsers read "\" as "/" and drop tabs and newlines; three or more slashes start a new host there.
    if re.search(r"[\\\t\n\r]", href) or len(LEADING_SLASHES.match(href)[1]) > 2:
        return None
    try:
        url = urlsplit(urljoin(page_url, href))
    except ValueError:
        return None
    return f"{url.scheme}://{url.netloc}{url.path or '/'}"


class SeoTags(HTMLParser):
    def __init__(self, page_url=""):
        super().__init__()
        self.page_url = page_url
        self.canonicals = []
        self.noindex = False
        self.nofollow = False
        self.links = set()
        self.template_depth = 0

    def handle_starttag(self, tag, attrs):
        if tag == "template":
            self.template_depth += 1
        # Template content is an inert fragment: its links and meta tags are not part of the document.
        if self.template_depth:
            return
        attrs = {name: value or "" for name, value in attrs}
        if tag == "link" and "canonical" in attrs.get("rel", "").lower().split():
            self.canonicals.append(attrs.get("href", ""))
        if tag == "meta" and attrs.get("name", "").lower() in ("robots", "googlebot"):
            directives = robots_directives(attrs.get("content", ""))
            self.noindex |= bool({"noindex", "none"} & directives)
            self.nofollow |= bool({"nofollow", "none"} & directives)
        if tag == "a" and "href" in attrs:
            target = link_target(self.page_url, attrs["href"])
            if target:
                self.links.add(target)

    def handle_endtag(self, tag):
        if tag == "template" and self.template_depth:
            self.template_depth -= 1
