# Status

Updated 2026-12-22. Work happens on `claude/native-apps`.

## Phase 0, proof of feasibility: built, waiting for measurements on real devices

What exists: one Rust engine used by a Windows app and an Android app. Open (including password), scroll, zoom, search, add Hebrew text, pen, highlighter, save as. The UI is a test bench, **not** the new design; that is phase 2.

| Check | Result |
|---|---|
| Windows installer / Android APK size | 6.2 MB / 8.3 MB |
| 500 pages: open and draw a page (Windows CI machine) | 12 ms |
| Draw a page 1200 px wide (same machine) | median 4.5 ms |
| Search all 500 pages (same machine) | 0.55 s |
| Add a line of text | under 1 ms, whatever the document's size |
| Hebrew, mixed English, numbers, vowel points | identical in PDFium and Poppler |
| Edits on rotated and cropped pages | correct |
| Installed and launched in CI, Windows | runs |
| Installed and used in CI, Android emulator | page drawn; scrolling 500 pages at 60 fps, 1 late frame of 359; 4.1 s to start (emulated ARM, so check on a phone) |

Builds to install: [workflow run 50980084839](https://github.com/ohavs/Hebrew-PDF-Editor/actions/runs/50980084839), artifacts `windows-installer` and `android-apk`. Artifacts expire; run the workflow again for new ones.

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

## Next: phase 1, the core

1. `crates/engine`: a document model of its own: an unchanged base file plus a log of operations, each object with a stable id. Undo, redo and later sync all come from that log. Phase 0 edits PDFium's document directly, which has to change.
2. Edits kept as standard PDF annotations where possible, so they stay editable in other apps.
3. Page operations: reorder, rotate, delete, duplicate, insert, merge, split, extract.
4. Real form filling. True redaction. Image-only compression.
5. A corpus of real-world files (ask the user for examples: bank, government forms, scans).

Phase 2, clickable design prototypes, can run alongside it.
