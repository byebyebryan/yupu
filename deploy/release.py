"""Build the two Worker variants from the public Git tree, without credentials."""

import hashlib
import json
import re
import subprocess
from pathlib import Path
from xml.etree import ElementTree as ET

HERE = Path(__file__).resolve().parent
LIVE = "yupu.byebyebryan.com"
CANDIDATE = "yupu-rc.byebyebryan.com"
SITES = {"candidate": (CANDIDATE, "yupu-candidate"), "production": (LIVE, "yupu-web")}
ORIGIN = "https://" + LIVE
CHAPTERS = [
    "jiqiren",
    "santiaochuan",
    "disigezhongzu",
    "wenquxing",
    "shujiazuoye",
    "shouyinji",
    "siquche",
    "zuqiudui",
    "wanzixi",
]
HTML = ["index", "about", *CHAPTERS, "guestbook"]
BOOKS = ["yupu." + ext for ext in ("epub", "txt", "md", "pdf")]
LEGACY = {"CNAME": LIVE.encode(), ".nojekyll": b""}
PUBLIC = (
    set(BOOKS)
    | {x + ".html" for x in HTML}
    | {
        "apple-touch-icon.png",
        "favicon.ico",
        "favicon.png",
        "favicon.svg",
        "robots.txt",
        "sitemap.xml",
    }
    | {
        "assets/" + x
        for x in [
            "about.css",
            "analytics.js",
            "boat-1.svg",
            "boat-2.svg",
            "boat-3.svg",
            "byline.svg",
            "cover.jpg",
            "display.woff2",
            "evening.webp",
            "guestbook.css",
            "guestbook.js",
            "ink.webp",
            "lead-license.txt",
            "lead.woff2",
            "letters.js",
            "letters.woff2",
            "preferences.js",
            "reader.css",
            "reader.js",
            "reply.woff2",
            "river.webp",
            "script.svg",
            "share.jpg",
            "song-license.txt",
            "song.woff2",
            "thread.svg",
            "title.svg",
        ]
    }
)
TYPES = {
    ".css": "text/css",
    ".js": "application/javascript",
    ".html": "text/html",
    ".xml": "application/xml",
    ".md": "text/markdown",
    ".txt": "text/plain",
    ".pdf": "application/pdf",
    ".epub": "application/epub+zip",
    ".png": "image/png",
    ".ico": "image/vnd.microsoft.icon",
    ".webp": "image/webp",
    ".jpg": "image/jpeg",
    ".woff2": "font/woff2",
    ".svg": "image/svg+xml",
}
DISALLOW = b"User-agent: *\nDisallow: /\n"
ALIASES = {
    "/": "/index.html",
    **{"/" + p: "/" + p + ".html" for p in HTML},
    "/sitemap": "/sitemap.xml",
}
DATE = "2026-12-17"
GUARD = "noindex, nofollow, noarchive"


def require(test, message):
    if not test:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encode(x):
    return json.dumps(x, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def mime(path):
    ext = Path(path).suffix
    return TYPES[ext] + (
        "; charset=utf-8" if ext in {".css", ".html", ".txt", ".md", ".js"} else ""
    )


def checked_files(folder):
    require(
        folder.is_dir() and not folder.is_symlink(),
        "missing or linked release directory",
    )
    files = {}
    for path in folder.rglob("*"):
        rel = path.relative_to(folder).as_posix()
        require(not path.is_symlink(), "linked file " + rel)
        if path.is_dir():
            require(rel == "assets", "unexpected directory " + rel)
            continue
        if rel in LEGACY:
            require(
                path.is_file() and path.read_bytes() == LEGACY[rel],
                "invalid Pages metadata",
            )
            continue
        require(rel in PUBLIC and path.is_file(), "unexpected public file " + rel)
        require(
            0 < path.stat().st_size <= 25 * 1024 * 1024,
            "empty or oversized asset " + rel,
        )
        files[rel] = path.read_bytes()
    require(
        set(files) == PUBLIC,
        "missing release assets: " + str(sorted(PUBLIC - set(files))),
    )
    require(len(files) <= 20_000, "review asset count")
    return files


def validate(files):
    require(set(files) == PUBLIC, "missing or unexpected files")
    robots = f"User-agent: *\nAllow: /\n\nSitemap: {ORIGIN}/sitemap.xml\n"
    require(files["robots.txt"] == robots.encode(), "review robots policy")
    sm = ET.fromstring(files["sitemap.xml"])
    urls = [loc.text for loc in sm.iter("{http://www.sitemaps.org/schemas/sitemap/0.9}loc")]
    pages = {ORIGIN + ("/" if p == "index" else f"/{p}.html"): p for p in HTML if p != "guestbook"}
    require(
        len(urls) == len(set(urls)) and set(urls) == set(pages),
        "review sitemap entries",
    )
    for url, page in pages.items():
        html = files[page + ".html"].decode()
        require(
            html.count('rel="canonical"') == 1
            and f'<link rel="canonical" href="{url}">' in html
            and "noindex" not in html
            and CANDIDATE not in html,
            "review canonical " + page,
        )
    guest = files["guestbook.html"]
    require(
        b'name="robots" content="noindex,nofollow,noarchive"' in guest,
        "guestbook must stay private from search",
    )
    editions = set()
    for page in HTML:
        matches = re.findall(rb'data-edition="([a-z0-9]+)"', files[page + ".html"])
        require(len(matches) == 1, "missing or duplicate reader edition " + page)
        editions.add(matches[0])
    require(len(editions) == 1, "mixed reader editions")
    return editions.pop().decode()


def source(repo, commit):
    """Require tracked regular files and compare with the reader's checkout."""
    require(re.fullmatch(r"[a-f0-9]{40}", commit), "full commit ID required")

    def git(*args):
        return subprocess.check_output(["git", "--no-replace-objects", "-C", str(repo), *args])

    require(git("rev-parse", "HEAD").strip().decode() == commit, "checkout moved")
    tree = git("ls-tree", "-rz", commit + ":docs").rstrip(b"\0").split(b"\0")
    files = {}
    for item in tree:
        meta, path = item.split(b"\t", 1)
        mode, kind, oid = meta.decode().split()
        name = path.decode()
        require(mode == "100644" and kind == "blob", "unexpected entry " + name)
        if name in LEGACY:
            require(git("cat-file", "blob", oid) == LEGACY[name], "invalid Pages metadata")
            continue
        require(name in PUBLIC, "unexpected file " + name)
        files[name] = git("cat-file", "blob", oid)
    require(files == checked_files(repo / "docs"), "checkout differs from Git")
    return files, validate(files)


def assemble(files, commit, edition, target):
    host, script = SITES[target]
    require(re.fullmatch(r"[a-f0-9]{40}", commit), "full commit ID required")
    require(validate(files) == edition, "unexpected edition")
    index = {k: sha(v) for k, v in sorted(files.items())}
    digest = sha(encode(index))
    assets = files.copy()
    headers = {
        "Cache-Control": "public, max-age=600, no-transform",
        "Referrer-Policy": "no-referrer",
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff",
        "X-Yupu-Build": digest,
        "X-Yupu-Revision": commit,
    }
    if target == "candidate":
        assets["robots.txt"] = DISALLOW
        headers.update(
            {
                "X-Robots-Tag": GUARD,
                "Cache-Control": "no-store, no-transform",
                "Content-Security-Policy": "connect-src 'self'; script-src 'self'; frame-src 'none'; form-action 'none'; object-src 'none'",
            }
        )
    routing = (
        "".join(f"{src} {dest} 200\n" for src, dest in ALIASES.items()) + "/assets /assets/ 301\n"
    )
    # Let the CDN negotiate compression for static text and images. Retain
    # no-transform in the script's policy for byte-accurate book ranges.
    static_headers = dict(headers)
    static_headers["Cache-Control"] = headers["Cache-Control"].removesuffix(", no-transform")
    h = "/*\n" + "".join(f"  {key}: {val}\n" for key, val in static_headers.items())
    # Serve the same MIME types on the edge and during local checks.
    h += "".join(f"/{name}\n  Content-Type: {mime(name)}\n" for name in sorted(assets))
    h += "".join(f"{src}\n  Content-Type: {mime(dest[1:])}\n" for src, dest in ALIASES.items())
    book = {"/" + n: {"size": len(files[n]), "mime": mime(n)} for n in BOOKS}
    policy = {
        "host": host,
        "headers": headers,
        "books": book,
        "aliases": ALIASES,
    }
    meta = {
        "main_module": "worker.mjs",
        "compatibility_date": DATE,
        "bindings": [
            {"name": "ASSETS", "type": "assets"},
            {"name": "POLICY", "type": "json", "json": policy},
        ],
        "assets": {
            "config": {
                "html_handling": "none",
                "not_found_handling": "none",
                "run_worker_first": sorted(book),
                "_headers": h,
                "_redirects": routing,
            }
        },
    }
    worker = HERE / "worker.mjs"
    require(worker.is_file() and not worker.is_symlink(), "invalid Worker module")
    module = worker.read_bytes()
    manifest = {}
    for name, content in sorted(assets.items()):
        key = sha(mime(name).encode() + b"\0" + content)[:32]
        manifest["/" + name] = {"hash": key, "size": len(content)}
    description = {
        "version": 1,
        "commit": commit,
        "edition": edition,
        "target": target,
        "host": host,
        "script": script,
        "origin": digest,
        "sourceHashes": index,
        "worker": sha(module),
        "metadata": sha(encode(meta)),
        "manifest": sha(encode(manifest)),
    }
    return {
        **{"public/" + k: v for k, v in assets.items()},
        "worker.mjs": module,
        "metadata.json": encode(meta) + b"\n",
        "manifest.json": encode(manifest) + b"\n",
        "release.json": encode(description) + b"\n",
    }
