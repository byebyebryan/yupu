"""Publish only the checked main revision. No DNS, routes or account settings."""

import argparse
import base64
import http.client
import json
import os
import re
import secrets
import subprocess
import time
import uuid

from links import links
from release import HERE, SITES, assemble, encode, mime, require, source
from smoke import verify

REPO = "byebyebryan/yupu"
GIT = "https://github.com/" + REPO


def check_main(commit):
    # A rerun of an old workflow must never undo a more recent release.
    head = subprocess.check_output(
        ["git", "ls-remote", "--exit-code", GIT + ".git", "refs/heads/main"],
        timeout=30,
    ).split()
    require(head == [commit.encode(), b"refs/heads/main"], "public main moved")


def multipart(parts):
    boundary = secrets.token_hex(24)
    body = bytearray()
    for name, filename, content_type, data in parts:
        fields = f'form-data; name="{name}"'
        if filename:
            fields += f'; filename="{filename}"'
        body.extend(
            f"--{boundary}\r\nContent-Disposition: {fields}\r\nContent-Type: {content_type}\r\n\r\n".encode()
        )
        body.extend(data)
        body.extend(b"\r\n")
    body.extend(f"--{boundary}--\r\n".encode())
    return "multipart/form-data; boundary=" + boundary, body


class Worker:
    def __init__(self, target, account, token):
        require(re.fullmatch("[a-f0-9]{32}", account), "missing Cloudflare account")
        require(token and token.startswith("cfat_"), "expected a Cloudflare account token")
        self.api = "/client/v4/accounts/" + account + "/workers/"
        self.script = "scripts/" + SITES[target][1]
        self.token = token

    def request(self, path, *, data=None, parts=None, jwt=None):
        require((path == "assets/upload?base64=true") == bool(jwt), "wrong credential type")
        headers = {"Authorization": "Bearer " + (jwt or self.token)}
        body = None
        if parts is not None:
            headers["Content-Type"], body = multipart(parts)
        elif data is not None:
            headers["Content-Type"], body = "application/json", encode(data)
        conn = http.client.HTTPSConnection("api.cloudflare.com", timeout=60)
        try:
            conn.request(
                "GET" if body is None else "POST", self.api + path, body=body, headers=headers
            )
            res = conn.getresponse()
            raw = res.read()
        finally:
            conn.close()
        # Neither the request nor response body is safe to log.
        result = json.loads(raw) if raw.startswith(b"{") else {}
        if not 200 <= res.status < 300 or result.get("success") is not True:
            codes = [e.get("code") for e in result.get("errors") or []]
            raise RuntimeError(f"Cloudflare {path} returned HTTP {res.status}, codes {codes}")
        return result["result"]

    def current(self):
        for attempt in range(3):
            try:
                active = self.request(self.script + "/deployments")["deployments"][0]
                break
            except (OSError, http.client.HTTPException, RuntimeError):
                if attempt == 2:
                    raise
                time.sleep(2**attempt)
        entries = active["versions"]
        require(len(entries) == 1 and entries[0]["percentage"] == 100, "unexpected traffic split")
        return active["id"], str(uuid.UUID(entries[0]["version_id"]))

    def assets(self, bundle):
        manifest = json.loads(bundle["manifest.json"])
        by_hash = {entry["hash"]: path[1:] for path, entry in manifest.items()}
        session = self.request(self.script + "/assets-upload-session", data={"manifest": manifest})
        require(session.get("jwt"), "missing upload credentials")
        if not session["buckets"]:
            return session["jwt"]
        requested = [k for bucket in session["buckets"] for k in bucket]
        require(
            len(set(requested)) == len(requested) and set(requested) <= by_hash.keys(),
            "unexpected asset upload request",
        )
        completion = None
        for bucket in session["buckets"]:
            parts = []
            for key in bucket:
                name = by_hash[key]
                data = bundle["public/" + name]
                parts.append((key, key, mime(name), base64.b64encode(data)))
            response = self.request("assets/upload?base64=true", parts=parts, jwt=session["jwt"])
            if response and response.get("jwt"):
                completion = response["jwt"]
        require(completion, "incomplete asset upload")
        return completion

    def upload(self, bundle, commit):
        metadata = json.loads(bundle["metadata.json"])
        metadata["assets"]["jwt"] = self.assets(bundle)
        metadata["annotations"] = {
            "workers/message": f"{REPO} {commit}",
            "workers/commit_sha": commit,
            "workers/repository_url": GIT,
        }
        parts = [
            ("metadata", None, "application/json", encode(metadata)),
            ("worker.mjs", "worker.mjs", "application/javascript+module", bundle["worker.mjs"]),
        ]
        version = self.request(self.script + "/versions", parts=parts)
        return str(uuid.UUID(version["id"]))

    def activate(self, version, message):
        result = self.request(
            self.script + "/deployments",
            data={
                "strategy": "percentage",
                "versions": [{"version_id": version, "percentage": 100}],
                "annotations": {"workers/message": message},
            },
        )
        return result["id"], version


def publish(worker, bundle, commit):
    check_main(commit)
    previous = worker.current()
    version = worker.upload(bundle, commit)
    print(f"Uploaded {version}. Previous version {previous[1]}.")
    check_main(commit)
    require(worker.current() == previous, "deployment changed during upload")
    deployed = None
    try:
        deployed = worker.activate(version, f"{REPO} {commit}")
        verify(bundle)
        require(worker.current() == deployed, "concurrent deployment")
    except Exception:
        # An interrupted write may already have taken effect. Never retire
        # another deployment, even one that selected a known older version.
        current = worker.current()
        if current == deployed or (
            deployed is None and current[1] == version and current != previous
        ):
            restored = worker.activate(previous[1], "Restore after failed release " + commit)
            require(worker.current() == restored, "rollback could not be confirmed")
            print("Restored", previous[1])
        else:
            print("Deployment not owned by this run. Left it untouched.")
        raise
    print(f"Verified {version} at 100% for {commit}.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", choices=SITES)
    args = parser.parse_args()
    env = os.environ
    require(
        env.get("GITHUB_REPOSITORY") == REPO
        and env.get("GITHUB_REPOSITORY_ID") == "1497497175"
        and env.get("GITHUB_REF") == "refs/heads/main"
        and env.get("GITHUB_EVENT_NAME") in ("push", "workflow_dispatch"),
        "unexpected workflow context",
    )
    worker = Worker(args.target, env.pop("CLOUDFLARE_ACCOUNT_ID"), env.pop("CLOUDFLARE_API_TOKEN"))
    commit = env["GITHUB_SHA"]
    files, edition = source(HERE.parent, commit)
    links(files)
    bundle = assemble(files, commit, edition, args.target)
    publish(worker, bundle, commit)


if __name__ == "__main__":
    main()
