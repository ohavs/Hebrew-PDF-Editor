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

A word is right when its letters and digits are; marks are not counted. Words right in a hundred, on 24 documents that the rules were made with and on 36 that they were not:

| | Phone | Office | Phone, unseen | Office, unseen |
|---|---|---|---|---|
| The Hebrew model alone | 84.6 | 84.3 | | |
| Both languages in one reading, the usual way | 94.4 | 94.2 | | |
| Two readings made one, word by word | 97.5 | 97.0 | 97.2 | 97.6 |
| With the drawn lines taken out first, a last ם for ס, and odd places read again from near (0.8.0) | 98.6 | 98.2 | 98.5 | 98.1 |
| With dark boxes turned light, what stands alone looked for, lines under words, letters that a typeface makes the model mistake, and unsure words read again at other sizes (0.11.0): **the app** | 99.1 | 98.7 | 99.2 | 98.8 |

The second set was looked at while 0.11.0 was made, so it is no longer unseen. How a new one does as documents is in `docs/STATUS.md`, "A scan made again".

What the models do, and is good to know before changing anything:

- They pass over a digit or a short word that stands alone, however clear it is. Written two to five times beside each other the same thing is read, and what comes back that many times is what is there (`again` in `engine.ts`).
- Letters higher than about 32 dots are read worse than the same ones made smaller.
- A word that is misread at one size is mostly read well at 85 or 70 parts of 100 of it. What two sizes agree on was right nearly every time, for words of four letters and more.
- "1111" is read as "m1".
- The point of a sum is passed over now and then (93800 for 938.00). `points.ts` looks for its ink.
- One picture says little: 24 slight variations of three pages had 46 words wrong before the readings at other sizes, and 8 after, and none of the pages looks any different.
- Where both models see as many digits, the English one was right 56 times of 56. The Hebrew one takes a 3 for a 5, and is as sure of it.
- The Hebrew dictionary holds many words that nobody writes. A letter is only mended when some different words of the page have the same mistake: one alone may be a name.

The larger models of Tesseract (tessdata_best) were no better. Handwriting is not read at all.
