# PDFresh, a PDF editor

One interface, two ways to ship it:

- **`src/`**: the React interface and, for now, all PDF work (pdf.js, pdf-lib). Builds the website and, with `--mode native`, the app. `src/native/` is what only the app has; code elsewhere asks `isNative`.
- **`app/src-tauri`**: the Tauri 2 shell for Windows and Android. Files, sharing, printing and updates; the Kotlin half is in `android/`.
- **`crates/engine`**: the Rust engine (PDFium) that is to replace the old internals tool by tool. Not used by the app yet.

Start with `docs/STATUS.md` (where we are, what is next) and `docs/PLAN.md` (the full plan, in Hebrew). Update STATUS.md at the end of every phase; the user clears the conversation between phases. Talk to the user in Hebrew.

## Branches

All native work goes on `claude/native-apps`. **Pushing any other branch deploys the live site** (`.github/workflows/deploy.yml` runs on every branch except that one).

## Commands

```bash
npm ci --legacy-peer-deps && (cd app && npm ci)
npm run build && npm test                        # the website
npm run build:native && NATIVE=1 npm test        # the same suite on the app's bundle, plus native.spec.ts
cargo test -p hebrew-pdf                         # the shell
cd app && npx tauri build --debug --no-bundle    # then run target/debug/hebrew-pdf
python3 scripts/fetch_pdfium.py linux-x64        # once, before the engine
cargo test                                       # engine
cargo run -p engine --example showcase -- /tmp   # tricky Hebrew, to check by eye
```

In the cloud container set `CHROMIUM_PATH=/opt/pw-browsers/chromium` for the browser tests, and split them with `--shard` and separate `--output` folders.

Linux builds need `libwebkit2gtk-4.1-dev librsvg2-dev libxdo-dev`. Installers for Windows and Android come from the "Native apps" workflow.

To check native code in the cloud container before pushing:

- Windows: `apt-get install mingw-w64`, then `cargo check -p hebrew-pdf --tests --target x86_64-pc-windows-gnu`.
- Android: the command line tools, platform and NDK can be downloaded from `dl.google.com`; then `scripts/android_project.sh` and `npx tauri android build --apk --debug --target aarch64 --ci` in `app/`. The script writes extra icons into `app/src-tauri/icons`: do not commit them. When Maven Central answers 429, a Gradle init script can point to Google's copy, `https://maven-central.storage-download.googleapis.com/maven2`.

## Name and icon

The app is PDFresh since 2026-12-23. Inside, the old name stays wherever changing it would cut off installed apps: the identifier, `hebrew-pdf.exe`, the databases, the registry names, the release files. `installer.nsh` lets an update take over the folder and shortcuts of "Hebrew PDF Editor"; `windows_smoke.mjs` proves it from 0.5.0.

The icon is drawn in `public/icons/icon.svg`. `app/src-tauri/icons/icon.json` adds Android's versions; `npx tauri icon src-tauri/icons/icon.json -o <temporary folder>` in `app/` makes the PNG and ICO files to copy.

## Releasing

Write what is new in `docs/RELEASE_NOTES.md` (Hebrew, shown inside the app), raise `version` in `app/src-tauri/tauri.conf.json`, `Cargo.toml` and `app/package.json`, and push. When every CI job passes, the "Native apps" workflow publishes a public release and every installed app offers it. A broken updater strands users on their version, so never release without the smoke tests' update step.

## Shell rules learned the hard way

- Android's WebView cannot pass request bodies to native code, so files cross as base64 chunks (`src/native/host.ts`). Bytes coming in use a custom scheme (`opened:`).
- `src/` must keep working on the website: build both.
- The Android project is generated in CI; `scripts/android_project.sh` adds our Kotlin and permissions.

## Engine rules learned the hard way

- PDFium is not thread-safe. Only `worker.rs`'s thread touches it.
- PDFium does no bidi or shaping. All text goes through `layout.rs`.
- PDFium tells fonts on a page apart by *name*. Every embedded subset needs a unique one (`fontname.rs`), or earlier and later text corrupt each other.
- `FPDFPage_GenerateContent` walks the whole document. Never call it per edit; pages are marked dirty and written on save or eviction.
- UI coordinates are points from the top-left of the page as displayed. `display_to_page` handles rotation and crop boxes.
