# Status

Updated 2026-12-22. Work happens on `claude/native-apps`.

## Read first: the user's reaction to v0.1.0

The user opened the Android app expecting the existing product (the website in `src/`: home screen, 17 tools, its design) and was shocked to find a bare test bench. Never ship them a stripped UI again without saying so up front.

New order, **approved by the user**: the next release carries the existing website's UI and all 17 tools inside the native shell, plus in-app updates. The Rust engine then replaces the old internals tool by tool, and the redesign is applied to a complete, working app. Known work: file open, save, share and print must go through native code, since browser downloads do not work in the app's WebView; fonts must be bundled.

**Start here:** build that release (version 0.2.0) from the existing website in `src/`, signed with the permanent keys, then send the user the two download links. Until then those links still serve the v0.1.0 test bench.

## Phase 0, proof of feasibility: built, waiting for measurements on real devices

What exists: one Rust engine used by a Windows app and an Android app. Open (including password), scroll, zoom, search, add Hebrew text, pen, highlighter, save as. The UI is a test bench, **not** the new design; that is phase 2.

| Check | Result |
|---|---|
| Windows installer / Android APK size | 6.2 MB / 16.9 MB |
| 500 pages: open and draw a page (Windows CI machine) | 12 ms |
| Draw a page 1200 px wide (same machine) | median 4.5 ms |
| Search all 500 pages (same machine) | 0.55 s |
| Add a line of text | under 1 ms, whatever the document's size |
| Hebrew, mixed English, numbers, vowel points | identical in PDFium and Poppler |
| Edits on rotated and cropped pages | correct |
| Installed and launched in CI, Windows | runs |
| Installed and used in CI, Android emulator | page drawn; scrolling 500 pages at 60 fps, 1 to 40 late frames of about 340 across seven runs; 3 to 6 s to start (emulated ARM, so check on a phone) |

Builds to install, always the newest release:
[Android](https://github.com/ohavs/Hebrew-PDF-Editor/releases/latest/download/hebrew-pdf-android.apk),
[Windows](https://github.com/ohavs/Hebrew-PDF-Editor/releases/latest/download/hebrew-pdf-windows.exe).
Raising `version` in `app/src-tauri/tauri.conf.json` (keep the root `Cargo.toml` and `app/package.json` in step) and pushing publishes a new public release.

**Ink gate passed:** the user tried pen and highlighter on their phone and reports they work excellently, so the phone UI stays in Tauri. Still open: the numbers, the Windows PC, and Acrobat.

### The gate: needs the user's own Windows PC and Android phone

1. Press **בדיקת מהירות** and copy the results.
2. Draw a dozen strokes with the pen, press it again: the ink line now has numbers.
3. Judge by feel: does the ink trail the finger?
4. Save a file with Hebrew text; open it in Acrobat and in Chrome; search and copy.

Pass: under a second to start on the PC, smooth scrolling, no noticeable ink lag. If ink lags on the phone, try a native ink layer; if that is not enough, build the phone UI in Kotlin/Compose over the same engine.

## Known gaps

- Reading text back through PDFium (so also Chrome): a bracket next to English at the end of a Hebrew line comes back reversed, and words with vowel points are split by line breaks. The page itself is right. Look at this in phase 1.
- Not checked in Acrobat yet.
- No undo, no pinch zoom, no warning when closing the window with unsaved changes. In a drawing mode one finger draws, so scrolling needs the **גלילה** tool.
- On Android the file name may show as "מסמך.pdf": the system hands over an opaque link.
- Text in a font lacking a character is reported, not replaced from another font.
- The installer is not code-signed, so Windows SmartScreen warns. The APK is signed with a test key.

## Next: phase 0.5, in-app updates (asked for by the user, both platforms)

See PLAN.md. Must be in the next release, so that every later one arrives inside the app.

- **Permanent signing keys** were generated on 2026-12-22 and sent to the user, who saved them as the Actions secret `APP_SIGNING_KEYS`. Checked in CI on 2026-12-22: readable, and the certificate matches the one below. Never print it or commit it.
  - The secret is base64 of a JSON object: `android_keystore_base64` (PKCS12), `android_key_alias`, `android_keystore_password`, `updater_private_key`, `updater_password`. In CI, `::add-mask::` every decoded value before using it.
  - Android certificate SHA-256: `3B:5B:8C:A3:A6:33:87:2E:62:29:57:B1:C1:7E:74:1C:86:2D:A8:36:75:F4:EB:FF:60:B7:67:A2:66:23:BB:86`
  - Updater public key, for `tauri.conf.json`: `dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEZBQjVBQzRGQzRBRUNBNUIKUldSYnlxN0VUNnkxK29qa0xxNy95MFVZMEFTUzRibWM1SzVaN1IvZitoMXlTdElyV0dTNHVLbi8K`
- The first APK with the permanent key cannot install over v0.1.0: tell the user to uninstall once.
- Windows: `tauri-plugin-updater`, with `latest.json` attached to the release. Android: that plugin does not cover it, so download, verify and hand the APK to the system installer (`REQUEST_INSTALL_PACKAGES`, `FileProvider`).

## Then: phase 1, the core

1. `crates/engine`: a document model of its own: an unchanged base file plus a log of operations, each object with a stable id. Undo, redo and later sync all come from that log. Phase 0 edits PDFium's document directly, which has to change.
2. Edits kept as standard PDF annotations where possible, so they stay editable in other apps.
3. Page operations: reorder, rotate, delete, duplicate, insert, merge, split, extract.
4. Real form filling. True redaction. Image-only compression.
5. A corpus of real-world files (ask the user for examples: bank, government forms, scans).

Phase 2, clickable design prototypes, can run alongside it.
