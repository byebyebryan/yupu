"""Offline release and failure-path checks, safe to run on pull requests."""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import publish
import release as rel
from links import links


class Book(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        repo = rel.HERE.parent
        cls.commit = (
            subprocess.check_output(["git", "-C", str(repo), "rev-parse", "HEAD"]).strip().decode()
        )
        if "GITHUB_SHA" in os.environ:
            rel.require(os.environ["GITHUB_SHA"] == cls.commit, "wrong workflow checkout")
        cls.files, cls.edition = rel.source(repo, cls.commit)
        cls.bundles = {t: rel.assemble(cls.files, cls.commit, cls.edition, t) for t in rel.SITES}

    def test_links_and_fragments(self):
        urls, anchors = links(self.files)
        self.assertTrue(urls and anchors)
        for bad in [
            '<a href="missing.html">',
            '<a href="#absent">',
            '<img src="assets/cover.jpg?v=bad">',
        ]:
            with self.assertRaises(ValueError):
                links({**self.files, "index.html": self.files["index.html"] + bad.encode()})

    def test_indexing(self):
        for name, value in [
            ("robots.txt", rel.DISALLOW),
            ("sitemap.xml", b"<urlset/>"),
            ("about.html", b"<html/>"),
            ("guestbook.html", b"<html/>"),
            (
                "wenquxing.html",
                self.files["wenquxing.html"].replace(self.edition.encode(), b"stale"),
            ),
        ]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                rel.validate({**self.files, name: value})

    def test_assets(self):
        a, b = self.bundles["candidate"], self.bundles["production"]
        self.assertEqual(set(a), set(b))
        self.assertEqual(
            {k for k in a if a[k] != b[k]},
            {"metadata.json", "manifest.json", "release.json", "public/robots.txt"},
        )
        self.assertEqual(a["public/robots.txt"], rel.DISALLOW)
        for target, bundle in self.bundles.items():
            meta = json.loads(bundle["metadata.json"])
            self.assertEqual({x["name"] for x in meta["bindings"]}, {"ASSETS", "POLICY"})
            self.assertEqual(set(meta), {"main_module", "compatibility_date", "bindings", "assets"})
            config = meta["assets"]["config"]
            self.assertEqual(config["run_worker_first"], sorted("/" + name for name in rel.BOOKS))
            self.assertEqual(config["html_handling"], "none")
            self.assertEqual(config["not_found_handling"], "none")
            for header in ("noindex", "no-store", "connect-src 'self'"):
                self.assertEqual(header in config["_headers"], target == "candidate")
            manifest = json.loads(bundle["manifest.json"])
            self.assertEqual(set(manifest), {"/" + name for name in rel.PUBLIC})
            self.assertEqual({k[7:] for k in bundle if k.startswith("public/")}, rel.PUBLIC)
            for name in rel.PUBLIC:
                data = bundle["public/" + name]
                self.assertEqual(manifest["/" + name]["size"], len(data))
                self.assertTrue(data)
                self.assertEqual(
                    data,
                    rel.DISALLOW
                    if name == "robots.txt" and target == "candidate"
                    else self.files[name],
                )

    def test_reject_unexpected_content(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            for name, body in self.files.items():
                f = folder / name
                f.parent.mkdir(exist_ok=True)
                f.write_bytes(body)
            for name in (
                ".env",
                "notes.md",
                "_redirects",
                "assets/other.css",
                "CNAME",
                ".nojekyll",
            ):
                extra = folder / name
                extra.write_bytes(b"unlisted")
                with self.assertRaisesRegex(ValueError, "unexpected"):
                    rel.checked_files(folder)
                extra.unlink()
            f = folder / "index.html"
            f.unlink()
            f.symlink_to(folder / "about.html")
            with self.assertRaisesRegex(ValueError, "linked"):
                rel.checked_files(folder)
            f.unlink()
            with self.assertRaisesRegex(ValueError, "missing"):
                rel.checked_files(folder)
            with f.open("wb") as fp:
                fp.truncate(25 * 1024 * 1024 + 1)
            with self.assertRaisesRegex(ValueError, "oversized"):
                rel.checked_files(folder)

    def test_upload_protocol(self):
        b = self.bundles["candidate"]
        client = publish.Worker("candidate", "0" * 32, "cfat_test")
        hashes = [e["hash"] for e in json.loads(b["manifest.json"]).values()]
        with patch.object(client, "request") as request:
            request.return_value = {"jwt": "already-uploaded", "buckets": []}
            self.assertEqual(client.assets(b), "already-uploaded")
            request.side_effect = [
                {"jwt": "session", "buckets": [hashes[:1], hashes[1:2]]},
                None,
                {"jwt": "complete"},
            ]
            self.assertEqual(client.assets(b), "complete")
            self.assertEqual(request.call_args.kwargs["jwt"], "session")
            request.side_effect = [{"jwt": "session", "buckets": [hashes[:1]]}, None]
            with self.assertRaisesRegex(ValueError, "incomplete"):
                client.assets(b)


class Promotion(unittest.TestCase):
    def setUp(self):
        self.worker = Mock()
        self.prev = ("before", "old")
        self.fresh = ("release", "new")
        self.restored = ("restore", "old")
        self.worker.upload.return_value = "new"
        self.worker.activate.side_effect = [self.fresh, self.restored]
        self.main = self.enterContext(patch.object(publish, "check_main"))
        self.health = self.enterContext(patch.object(publish, "verify"))
        self.enterContext(patch("builtins.print"))

    def run_release(self, *after):
        self.worker.current.side_effect = [self.prev, self.prev, *after]
        publish.publish(self.worker, {}, "1" * 40)

    def test_success(self):
        self.run_release(self.fresh)
        self.health.assert_called_once()
        self.assertEqual(self.worker.activate.call_count, 1)

    def test_stale_push(self):
        self.main.side_effect = [None, ValueError("stale")]
        with self.assertRaisesRegex(ValueError, "stale"):
            self.run_release()
        self.worker.activate.assert_not_called()

    def test_failed_health_check_restores_previous(self):
        self.health.side_effect = ValueError("wrong bytes")
        with self.assertRaisesRegex(ValueError, "wrong bytes"):
            self.run_release(self.fresh, self.restored)
        self.assertEqual(self.worker.activate.call_args.args[0], "old")

    def test_ambiguous_write(self):
        self.worker.activate.side_effect = [TimeoutError(), self.restored]
        with self.assertRaises(TimeoutError):
            self.run_release(self.fresh, self.restored)
        self.assertEqual(self.worker.activate.call_args.args[0], "old")

    def test_never_overwrite_another_deployment(self):
        self.health.side_effect = ValueError("stale response")
        with self.assertRaisesRegex(ValueError, "stale response"):
            self.run_release(("another-run", "new"))
        self.assertEqual(self.worker.activate.call_count, 1)

    def test_no_secrets_on_untrusted_refs(self):
        with (
            patch.dict(
                os.environ,
                {
                    "GITHUB_REPOSITORY": publish.REPO,
                    "GITHUB_REPOSITORY_ID": "1497497175",
                    "GITHUB_EVENT_NAME": "pull_request",
                    "GITHUB_REF": "refs/pull/1/merge",
                },
                clear=True,
            ),
            patch("sys.argv", ["publish.py", "production"]),
            self.assertRaisesRegex(ValueError, "workflow context"),
        ):
            publish.main()


if __name__ == "__main__":
    unittest.main(verbosity=2)
