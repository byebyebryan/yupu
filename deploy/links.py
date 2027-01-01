"""Validate public links and fragment IDs without following any external requests."""

import re
from html.parser import HTMLParser
from urllib.parse import unquote, urljoin, urlsplit

from release import ALIASES, HTML, ORIGIN, require, sha


class Index(HTMLParser):
    def __init__(self, content):
        super().__init__()
        self.ids = set()
        self.refs = []
        self.feed(content.decode())

    def handle_starttag(self, tag, attrs):
        d = dict(attrs)
        if d.get("id"):
            require(d["id"] not in self.ids, "duplicate id " + d["id"])
            self.ids.add(d["id"])
        for k in ("href", "src", "data-src", "poster"):
            if d.get(k):
                self.refs.append(d[k])
        if d.get("property") in {"og:image", "og:url"}:
            self.refs.append(d["content"])


def links(files):
    docs = {page + ".html": Index(files[page + ".html"]) for page in HTML}
    targets = set()
    anchors = set()
    for name, body in files.items():
        if name.endswith(".html"):
            refs = docs[name].refs
        elif name.endswith(".css"):
            refs = re.findall(r"""url\(\s*["']?([^'"\s)]+)""", body.decode())
        else:
            continue
        for href in refs:
            url = urlsplit(urljoin(ORIGIN + "/" + name, href))
            if url.scheme + "://" + url.netloc != ORIGIN:
                continue
            real = unquote(url.path)
            dest = ALIASES.get(real, real).lstrip("/")
            require(dest in files, f"broken local link {name} -> {href}")
            if url.fragment:
                anchor = unquote(url.fragment)
                topic = dest == "guestbook.html" and re.fullmatch("s[1-9]", anchor)
                require(
                    topic or (dest in docs and anchor in docs[dest].ids),
                    f"bad anchor {name} -> {href}",
                )
                anchors.add((dest, anchor))
            if url.query.startswith("v="):
                require(
                    url.query[2:] == sha(files[dest])[:12],
                    "invalid version tag " + dest,
                )
            targets.add((url.path + ("?" + url.query if url.query else ""), dest))
    return sorted(targets), sorted(anchors)
