"""Validate or publish one immutable question-bank release using the scoped release credential."""

import argparse
import json
import os
from pathlib import Path
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

MAX_BYTES = 40 * 1024 * 1024


def load_manifest(path):
    with path.open("rb") as source:
        raw = source.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("Manifest is larger than 40 MiB")
    manifest = json.loads(raw)
    release = manifest.get("release", "") if isinstance(manifest, dict) else ""
    if not isinstance(release, str) or not re.fullmatch(r"[a-z0-9][a-z0-9-]{2,31}", release):
        raise ValueError("Manifest requires a valid release ID")
    return raw


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--publish", action="store_true", help="Commit the validated release")
    args = parser.parse_args()
    try:
        raw = load_manifest(args.manifest)
        origin = os.environ.get("SAT_PUBLIC_ORIGIN", "")
        parsed = urllib.parse.urlsplit(origin)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password                 or parsed.path or parsed.query or parsed.fragment:
            raise ValueError("Set SAT_PUBLIC_ORIGIN to the production HTTPS origin")
        key = os.environ.get("SAT_CONTENT_RELEASE_KEY", "")
        if len(key) < 32:
            raise ValueError("Provide the scoped release credential via SAT_CONTENT_RELEASE_KEY")
        base = origin + "/api/ops/content?dryRun="
        for mode in ("true", "false") if args.publish else ("true",):
            req = urllib.request.Request(
                base + mode,
                data=raw,
                headers={"Content-Type": "application/json", "X-SAT-Release-Key": key,
                         "User-Agent": "SATAcademy-content-release"},
                method="POST",
            )
            # Credentials remain scoped to exactly the configured origin.
            with urllib.request.build_opener(NoRedirect()).open(req, timeout=90) as response:
                result = json.load(response)
            if result.get("validated") is not True:
                raise ValueError(f"Content validation found {result.get('errorCount', 'unknown')} problems")
            print("Content validated" if mode == "true" else "Content release committed")
    except urllib.error.HTTPError as error:
        print(f"Content API returned HTTP {error.code}.", file=sys.stderr)
        return 1
    except (ValueError, OSError) as error:
        print(str(error), file=sys.stderr)
        return 1
    return 0


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


if __name__ == "__main__":
    sys.exit(main())
