# How scans are read, and how to measure it

What runs in the app is `src/ocr/`: Tesseract as WebAssembly (`tesseract-wasm`) with two models, one after the other's words. Nothing is trained here.

| File | What it is |
|---|---|
| `src/ocr/heb.model` | `heb.traineddata` of tessdata_fast, as it is. Its own list of words is also the dictionary (`dictionary.ts`) |
| `src/ocr/eng.model` | `eng.traineddata` of tessdata_fast without its list of words, which is nine tenths of it and changed nothing: `combine_tessdata -u`, delete `lstm-word-dawg`, `combine_tessdata` |
| `FONT` in `layer.ts` | `unseen_font.py` |

Measuring runs the app's own code, on documents that are made up and so are known to the letter. They need Python (numpy, opencv) and Node.

| Step | How |
|---|---|
| Letters, invoices, forms, contracts, columns, manuals, in twelve Hebrew typefaces | `node documents.cjs <how many> <folder> <seed>`, from a folder with the `@fontsource` packages it names |
| As a phone photographs them (through the app's cleaning) and as an office scanner gives them, 200 dots to an inch | `SCAN_LAB=<folder> python photographs.py <folder>` |
| Words read right at their place, and in the right order | `python read.py <folder> phone\|office [how many wrong ones to show]`. `RULES=0` leaves the drawn lines in |

A word is right when its letters and digits are; marks are not counted. What was measured on 2026-12-24, words right in a hundred, on 24 documents that the rules were made with and on 36 that they were not:

| | Phone | Office | Phone, unseen | Office, unseen |
|---|---|---|---|---|
| The Hebrew model alone | 84.6 | 84.3 | | |
| Both languages in one reading, the usual way | 94.4 | 94.2 | | |
| Two readings made one, word by word | 97.5 | 97.0 | 97.2 | 97.6 |
| With the drawn lines taken out first, a last ם for ס, and odd places read again from near: **the app** | 98.6 | 98.2 | 98.5 | 98.1 |

The larger models of Tesseract (tessdata_best) were no better. Handwriting is not read at all.
