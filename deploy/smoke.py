"""Read back the deployed site without following redirects or running any site JS."""

import http.client
import json
import time
from concurrent.futures import ThreadPoolExecutor

from release import ALIASES, BOOKS, GUARD, SITES, mime, require


def get(host, path, headers=None, *, https=True):
    cls = http.client.HTTPSConnection if https else http.client.HTTPConnection
    client = cls(host, timeout=15)
    try:
        client.request(
            "GET",
            path,
            headers={
                "User-Agent": "Yupu-Release-Check/1",
                "Accept-Encoding": "identity",
                "Sec-GPC": "1",
                **(headers or {}),
            },
        )
        result = client.getresponse()
        return result.status, {k.lower(): v for k, v in result.getheaders()}, result.read()
    finally:
        client.close()


def retry(check, delays=(0, 2, 5, 10)):
    """Retry read-only checks while a new deployment propagates."""
    for delay in delays:
        time.sleep(delay)
        try:
            return check()
        except (OSError, http.client.HTTPException, ValueError) as error:
            failure = error
    raise failure


def verify(bundle):
    info = json.loads(bundle["release.json"])
    preview = info["target"] == "candidate"
    host, _ = SITES[info["target"]]

    def read(path, expected=200, headers=None):
        code, h, data = get(host, path, headers)
        require(code == expected, f"{path}: HTTP {code}, expected {expected}")
        require(h.get("x-yupu-revision") == info["commit"], "stale version " + path)
        require(h.get("x-yupu-build") == info["origin"], "unexpected build " + path)
        require(h.get("referrer-policy") == "no-referrer", "referrer policy " + path)
        if preview or expected == 404:
            require(h.get("x-robots-tag") == GUARD, "indexing guard " + path)
        else:
            require("noindex" not in h.get("x-robots-tag", ""), "noindex on live " + path)
        if preview:
            require("no-store" in h.get("cache-control", ""), "cacheable preview " + path)
            require(
                "connect-src 'self'" in h.get("content-security-policy", ""), "preview CSP " + path
            )
        else:
            require("content-security-policy" not in h, "preview CSP on live " + path)
        return h, data

    def asset(path, name):
        h, data = read(path)
        require(data == bundle["public/" + name], "wrong content " + path)
        require(h.get("content-type", "").lower() == mime(name), "MIME " + path)
        if name in BOOKS:
            h, part = read(path, 206, {"Range": "bytes=19-123"})
            require(
                h.get("content-range") == f"bytes 19-123/{len(data)}" and part == data[19:124],
                "download range " + path,
            )

    retry(lambda: asset("/", "index.html"), (0, 2, 4, 8, 12, 20, 30))
    targets = {"/" + name: name for name in info["sourceHashes"]}
    targets.update({path: name[1:] for path, name in ALIASES.items() if path != "/"})
    targets["/wenquxing?from=%E6%A6%86%E6%B5%A6"] = "wenquxing.html"
    with ThreadPoolExecutor(max_workers=5) as pool:

        def check(item):
            retry(lambda: asset(*item))

        list(pool.map(check, targets.items()))

    def routing():
        for missing in ("/missing.html", "/CNAME", "/.nojekyll", "/deploy/release.py"):
            _, body = read(missing, 404)
            require(b'href="/#contents"' in body, "missing return to contents")
        path = "/jiqiren?from=reader&via=1"
        code, h, _ = get(host, path, https=False)
        require(code == 301 and h.get("location") == "https://" + host + path, "HTTPS redirect")

    retry(routing)
    print(f"{host}: {len(info['sourceHashes'])} files, aliases, ranges, HTTPS and 404 passed")
