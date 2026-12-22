#!/usr/bin/env python3
"""CI only: unpack the APP_SIGNING_KEYS secret.

Usage: signing_keys.py <folder>. Writes the Android keystore there and exports
what the signing tools read from the environment, with every value masked.
"""
import base64
import json
import os
import pathlib
import sys

folder = pathlib.Path(sys.argv[1])
try:
    keys = json.loads(base64.b64decode(os.environ["APP_SIGNING_KEYS"]))
except Exception:
    sys.exit("APP_SIGNING_KEYS is missing or unreadable")

for name, value in keys.items():
    if name == "android_key_alias":
        continue  # an ordinary word, not a secret; masking it garbles the logs
    for line in str(value).splitlines():
        if line.strip():
            print(f"::add-mask::{line}")

keystore = folder / "app.p12"
keystore.touch(mode=0o600)
keystore.write_bytes(base64.b64decode(keys["android_keystore_base64"]))
exported = {
    "ANDROID_KEYSTORE": keystore,
    "ANDROID_KEY_ALIAS": keys["android_key_alias"],
    "ANDROID_KEYSTORE_PASSWORD": keys["android_keystore_password"],
    "TAURI_SIGNING_PRIVATE_KEY": keys["updater_private_key"],
    "TAURI_SIGNING_PRIVATE_KEY_PASSWORD": keys["updater_password"],
}
with open(os.environ["GITHUB_ENV"], "a", encoding="utf-8") as env:
    for name, value in exported.items():
        value = str(value).strip()
        assert "\n" not in value, name
        env.write(f"{name}={value}\n")
