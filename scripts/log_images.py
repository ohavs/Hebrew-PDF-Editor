#!/usr/bin/env python3
"""Print small copies of screenshots into the CI log, as base64.

The cloud container can read job logs but not artifacts. To get them back:
gh api repos/<repo>/actions/jobs/<id>/logs | log_images.py --extract <folder>
"""
import base64
import pathlib
import re
import subprocess
import sys

if sys.argv[1] == "--extract":
    folder = pathlib.Path(sys.argv[2])
    folder.mkdir(parents=True, exist_ok=True)
    parts: dict[str, str] = {}
    for name, data in re.findall(r"IMAGE (\S+) (\S+)", sys.stdin.read()):
        parts[name] = parts.get(name, "") + data
    for name, data in parts.items():
        (folder / name).write_bytes(base64.b64decode(data))
        print(folder / name)
    sys.exit()

subprocess.run([sys.executable, "-m", "pip", "install", "-q", "--break-system-packages", "pillow"], check=True)
from PIL import Image  # noqa: E402

for path in sys.argv[1:]:
    image = Image.open(path).convert("RGB")
    image.thumbnail((1100, 1100))
    small = pathlib.Path(path).with_suffix(".jpg")
    image.save(small, quality=70)
    data = base64.b64encode(small.read_bytes()).decode()
    for at in range(0, len(data), 4000):
        print(f"IMAGE {small.name} {data[at:at + 4000]}")
