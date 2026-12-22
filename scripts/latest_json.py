#!/usr/bin/env python3
"""Write the file the installed apps read to learn about a new version.

Usage: latest_json.py <version> <base url> <notes file> <platform>=<file>...
Each file must have its signature beside it, as <file>.sig.
"""
import json
import pathlib
import sys

version, base, notes, *assets = sys.argv[1:]
platforms = {}
for asset in assets:
    platform, path = asset.split("=", 1)
    path = pathlib.Path(path)
    signature = path.with_name(path.name + ".sig").read_text().strip()
    platforms[platform] = {"url": f"{base}/{path.name}", "signature": signature}
print(json.dumps({
    "version": version,
    "notes": pathlib.Path(notes).read_text(encoding="utf-8").strip(),
    "platforms": platforms,
}, indent=2))
