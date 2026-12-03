"""Read server-rendered SEO tags with an HTML parser."""
from html.parser import HTMLParser
import re
from urllib.parse import urljoin, urlsplit


def robots_directives(value):
    return set(re.split(r"[,\s:]+", value.lower()))


def blocks_indexing(value):
    return bool({"noindex", "none"} & robots_directives(value))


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
        attrs = {name: value or "" for name, value in attrs}
        if tag == "template":
            self.template_depth += 1
        if tag == "link" and "canonical" in attrs.get("rel", "").lower().split():
            self.canonicals.append(attrs.get("href", ""))
        if tag == "meta" and attrs.get("name", "").lower() in ("robots", "googlebot"):
            directives = robots_directives(attrs.get("content", ""))
            self.noindex |= bool({"noindex", "none"} & directives)
            self.nofollow |= bool({"nofollow", "none"} & directives)
        # Template content is inert: crawlers do not follow links that exist only inside it.
        if tag == "a" and "href" in attrs and not self.template_depth:
            url = urlsplit(urljoin(self.page_url, attrs["href"].strip()))
            self.links.add(f"{url.scheme}://{url.netloc}{url.path or '/'}")

    def handle_endtag(self, tag):
        if tag == "template" and self.template_depth:
            self.template_depth -= 1
