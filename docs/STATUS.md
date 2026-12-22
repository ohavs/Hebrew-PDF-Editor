# Status

Updated 2026-12-22. Work happens on `claude/native-apps`.

## Where we are: version 0.2.0, the whole product as an app

After v0.1.0 (a bare test bench) shocked the user, the approved order is: first the existing website's UI and all its tools inside the native shell, with in-app updates; then the Rust engine replaces the old internals tool by tool; the redesign is applied to a complete, working app. Never ship a stripped UI again without saying so up front.

0.2.0 is that first step. The app is built from `src/`, the website's own code; what differs is small and lives in `src/native/` and `app/src-tauri/`.

| What | How |
|---|---|
| Saving | Straight to the Downloads folder, never overwriting. The name is asked inside the app, as on the website |
| Sharing | Android's share screen. On Windows, the web view's own if it has one, else saving |
| Printing | Android's print screen gets the PDF. Windows prints pages as 200 dpi pictures |
| Opening from outside | Double click on Windows; "open with" and "share to" on Android |
| Fonts | Bundled, all families the website loads from Google |
| Updates | Button on the home page and a quiet check at launch. One Rust implementation for both systems (`updates.rs`), not Tauri's plugin, which lacks Android |
| Old phones | The app uses pdf.js's legacy build, since a phone's web view can be old |

Builds to install, always the newest release:
[Android](https://github.com/ohavs/Hebrew-PDF-Editor/releases/latest/download/hebrew-pdf-android.apk),
[Windows](https://github.com/ohavs/Hebrew-PDF-Editor/releases/latest/download/hebrew-pdf-windows.exe).
How to release: see CLAUDE.md.

### What CI proves on every build

- The website's whole browser suite passes on the app's bundle, under the app's security policy.
- Windows: installs, opens a PDF it was launched with, saves to Downloads, then updates itself from a locally served signed copy and reopens.
- Android emulator: creates a document, saves, shares, prints, opens a PDF from outside, then installs a signed update over itself.

### Waiting for the user

- 0.2.0 is published (2026-12-22), both signatures checked against the public files. Install it on the PC and the phone. **On the phone, v0.1.0 must be uninstalled first**: it was signed with a test key.
- Paper output of printing, and how it feels on a real phone. Neither can be checked in CI.
- Phase 0's speed numbers and the Acrobat check were never sent. They need v0.1.0's test bench (release v0.1.0, code at commit 21a6fd1), and are only worth asking for when the engine returns to the app.

## Known gaps

- The limits of the old internals still apply (table in PLAN.md section 1): added text is saved as a picture, covering is not redaction, compression turns pages into pictures.
- Flipbook from a URL is still subject to the other site's cross-origin rule, as on the website. The native side could fetch it instead.
- Saving always goes to Downloads; there is no "save over the original" yet.
- The Windows installer is not code-signed, so SmartScreen warns on the first install.
- Engine only: reading text back through PDFium, a bracket next to English at the end of a Hebrew line comes back reversed, and words with vowel points are split by line breaks.

## Signing keys

Permanent, generated on 2026-12-22. The user holds a copy; CI reads the Actions secret `APP_SIGNING_KEYS` through `scripts/signing_keys.py`. Never print or commit it. Losing it means no installed app can ever be updated.

- Base64 of a JSON object: `android_keystore_base64` (PKCS12), `android_key_alias`, `android_keystore_password`, `updater_private_key`, `updater_password`.
- Android certificate SHA-256: `3B:5B:8C:A3:A6:33:87:2E:62:29:57:B1:C1:7E:74:1C:86:2D:A8:36:75:F4:EB:FF:60:B7:67:A2:66:23:BB:86`. CI refuses to build with any other.
- The updater's public key is in `updates.rs`.

## Next: phase 1, the core

1. `crates/engine`: a document model of its own: an unchanged base file plus a log of operations, each object with a stable id. Undo, redo and later sync all come from that log. Phase 0 edits PDFium's document directly, which has to change.
2. Edits kept as standard PDF annotations where possible, so they stay editable in other apps.
3. Page operations: reorder, rotate, delete, duplicate, insert, merge, split, extract.
4. Real form filling. True redaction. Image-only compression.
5. A corpus of real-world files (ask the user for examples: bank, government forms, scans).

Phase 2, clickable design prototypes, runs alongside it.

## Redesign: what the user asked for (2026-12-22)

Nothing of this goes into the app before the user approves the prototype.

**Now:** the clickable prototype is with the user: https://claude.ai/artifact/RS8phpGVo8WaPui9yENhbM, source in `docs/prototype/` (plain files, serve the folder). It has the phone app, the Windows app and a tab where the user ticks proposed features and copies the choice. Waiting for: approval or changes, and that list. Then build it into the app on the existing tools, with the `motion` package.

- From three reference pictures take **layout and general look**, not their styling. One design line for both apps; the present colours stay.
- Phone: like "PDFlex". Tools in the bottom bar, dashed drop area, large option cards, one wide action button.
- Windows home: like the "DOKU" dashboard. Side menu, search on top, a row of cards, documents with previews, grid or list.
- Editor: close to today's. Labelled tools on top, a context row under them, page thumbnails at the side. Polish it.
- It is a **PDF reader** as much as an editor, on both systems.
- Tools used most: **merge, remove protection, organize**. On the phone the tools matter more than the editor.
- A print page of our own design on both. (Android still shows its own screen to choose the printer.)
- Motion everywhere, a pleasant response to every action, "butter smooth". Same language as the user's Noted app: two springs only, touch (k 520, c 25) and glide (k 230, c 30), interruptible, a light haptic on each action, no sounds. Their Car360 uses the `motion` package.
- Propose every feature popular PDF apps have; keep the less useful ones (shapes and such) in a separate optional list, together in one place.
