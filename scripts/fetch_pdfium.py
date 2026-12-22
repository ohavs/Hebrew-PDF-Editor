#!/usr/bin/env python3
"""Download the pinned PDFium build for a target into vendor/pdfium/<target>/.

The binaries come from the pypdfium2 wheels on PyPI: one source for every
platform, all from the same PDFium revision, and each pinned by SHA-256.

    python3 scripts/fetch_pdfium.py linux-x64 windows-x64 android-arm64
"""
import hashlib
import io
import pathlib
import sys
import urllib.request
import zipfile

BASE = "https://files.pythonhosted.org/packages/"
TARGETS = {
    "linux-x64": (
        "20/28/d021e6719da9ebceb75703cf14f7a497aca52e6540061cee6c3194108fd5/"
        "pypdfium2-5.16.0-py3-none-manylinux_2_17_x86_64.manylinux2014_x86_64.whl",
        "0e3db86fab2a61f32fee081bad893fd7935bf2ff48f1dadd4d38d53d27058e75",
    ),
    "windows-x64": (
        "9d/52/65bdecbc4f7114ec841e10d919226f2e159aee0437ca8f0453d3292389ab/"
        "pypdfium2-5.16.0-py3-none-win_amd64.whl",
        "20b6c37a2e88c2f8a446f4c64fa782fb55851202026bff743583be7ea7be47dc",
    ),
    "android-arm64": (
        "16/60/550c47903121475a0b0274cd9e462a70f79f670f69a284617b3022533226/"
        "pypdfium2-5.16.0-py3-none-android_23_arm64_v8a.whl",
        "748d6fcfe242b4cd71c4997fc1daf6c5027eff87b04523b58cffef781f1edba6",
    ),
}
LIBS = {"libpdfium.so", "pdfium.dll"}
ROOT = pathlib.Path(__file__).resolve().parent.parent


def fetch(target: str) -> None:
    path, want = TARGETS[target]
    out = ROOT / "vendor" / "pdfium" / target
    stamp = out / ".sha256"
    if stamp.exists() and stamp.read_text() == want:
        print(f"{target}: up to date")
        return
    with urllib.request.urlopen(BASE + path, timeout=120) as response:
        wheel = response.read()
    got = hashlib.sha256(wheel).hexdigest()
    if got != want:
        sys.exit(f"{target}: checksum mismatch, expected {want}, got {got}")
    out.mkdir(parents=True, exist_ok=True)
    found = False
    with zipfile.ZipFile(io.BytesIO(wheel)) as z:
        for name in z.namelist():
            base = name.rsplit("/", 1)[-1]
            if base in LIBS:
                (out / base).write_bytes(z.read(name))
                found = True
            elif "licenses/" in name and base:
                licenses = out / "licenses"
                licenses.mkdir(exist_ok=True)
                (licenses / name.split("licenses/", 1)[1].replace("/", "_")).write_bytes(z.read(name))
    if not found:
        sys.exit(f"{target}: no PDFium library inside the wheel")
    stamp.write_text(want)
    print(f"{target}: ready in {out}")


if __name__ == "__main__":
    names = sys.argv[1:]
    if not names or any(n not in TARGETS for n in names):
        sys.exit(f"usage: fetch_pdfium.py {{{'|'.join(TARGETS)}}} ...")
    for n in names:
        fetch(n)
