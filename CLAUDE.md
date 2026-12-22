# Hebrew PDF editor

Two products live here:

- **Native app (active work)**: `crates/engine` (Rust, PDFium) + `app/` (Tauri 2 shell and React UI), for Windows and Android.
- **Website**: `src/`, `e2e/`. Bug fixes only.

Start with `docs/STATUS.md` (where we are, what is next) and `docs/PLAN.md` (the full plan, in Hebrew). Update STATUS.md at the end of every phase; the user clears the conversation between phases. Talk to the user in Hebrew.

## Branches

All native work goes on `claude/native-apps`. **Pushing any other branch deploys the live site** (`.github/workflows/deploy.yml` runs on every branch except that one).

## Commands

```bash
python3 scripts/fetch_pdfium.py linux-x64        # once, before anything native
cargo test                                       # engine
cargo test --release performance -- --ignored --nocapture
cargo run -p engine --example showcase -- /tmp   # tricky Hebrew, to check by eye
cd app && npm install && npx tauri build --no-bundle
```

Linux builds need `libwebkit2gtk-4.1-dev librsvg2-dev libxdo-dev`. Installers for Windows and Android come from the "Native apps" workflow; the Android SDK is not available in the cloud container.

## Engine rules learned the hard way

- PDFium is not thread-safe. Only `worker.rs`'s thread touches it.
- PDFium does no bidi or shaping. All text goes through `layout.rs`.
- PDFium tells fonts on a page apart by *name*. Every embedded subset needs a unique one (`fontname.rs`), or earlier and later text corrupt each other.
- `FPDFPage_GenerateContent` walks the whole document. Never call it per edit; pages are marked dirty and written on save or eviction.
- UI coordinates are points from the top-left of the page as displayed. `display_to_page` handles rotation and crop boxes.
