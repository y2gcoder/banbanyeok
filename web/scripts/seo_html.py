"""Read server-rendered SEO tags with an HTML parser."""
from html.parser import HTMLParser
import re


def blocks_indexing(value):
    return bool({"noindex", "none"}.intersection(re.split(r"[,\s:]+", value.lower())))


class SeoTags(HTMLParser):
    def __init__(self):
        super().__init__()
        self.canonicals = []
        self.noindex = False

    def handle_starttag(self, tag, attrs):
        attrs = {name: value or "" for name, value in attrs}
        if tag == "link" and "canonical" in attrs.get("rel", "").lower().split():
            self.canonicals.append(attrs.get("href", ""))
        if tag == "meta" and attrs.get("name", "").lower() in ("robots", "googlebot"):
            self.noindex |= blocks_indexing(attrs.get("content", ""))
