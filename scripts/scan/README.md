# How the scanner was made, and how to measure it

`kernel.sh` builds `src/scan/kernel.wasm`. The rest is needed only to train the two networks again or to measure.
Everything is read from and written to one folder outside the repository, `SCAN_LAB` (about 15 GB), with Python (torch, numpy, opencv) and Node.

**The photographs with known corners that the figures come from are never trained on.** They only measure.

| Step | How |
|---|---|
| Surfaces and objects | `data/choose.py`, `data/fetch.py`, `data/objects.py`: Open Images, pictures under CC BY 2.0, into `oi/` |
| Sheets | `data/pages.mjs <part> <of> <total>`: letters, forms, tables, plans, receipts and notes with made-up words, into `pages/` |
| Photographs of them | `train/make.py <part> <of> <total> train\|val <folder> <seed> [hard\|near\|cut]`: a sheet in space, on a surface, under a light, with things over it. `near`: cut out around the page. `cut`: partly out of the photograph |
| The network that finds the page | `train/train.py <name> <hours> [from.pt] [rate]`, then `train/export.py <name>.pt src/scan/page.net` |
| The one that ships | The mean of two of them, weight by weight: one trained on `train` and `hard`, and the same one trained on with `near` as well. That mean was then trained for another hour with `cut` as well |
| The network that sees the light | `train/make_light.py <n>`, `train/train_light.py <name> <hours> [from.pt]`, then `export.py` to `src/scan/light.net` |

Measuring runs the app's own code from `src/scan/`, not a copy of it:

| What | How |
|---|---|
| Is the page found, and how exactly | `measure/pages.py <weights> <photographs of each background> <seed>`, on `smartdoc/frames` |
| The common way, to compare with | `measure/common.py`: edges, outlines, the largest one with four corners |
| Pages that are partly out of the photograph | `measure/cut.py <page weights> <photographs of each background> <seed> [show]`: how much of the page is lost. `SCAN=<another src/scan/>` measures other code, such as an older version |
| Sheets that are not flat | `measure/bent_sheets.py`, then `bent.mjs <page weights>` |
| Is a page seen where there is none | `measure/no_page.py <page weights>`, for the bounds in `watch.ts` |
| Is the clean page easier to read | `read_text.cjs`, `read_photos.py`, then `read.sh <light weights> photo,magic,threshold,color,gray,ink`: Tesseract reads sixteen pages of known text |
| The whole way, to look at | `measure/whole.py <page weights> <light weights> background01/magazine001 ...` |

`.mjs` files that load the app's code need `node --import ./ts.mjs`.

The test photographs are SmartDoc 2015, challenge 1 (Burie and others), as frames by J. Chazalon, CC BY 4.0:
github.com/jchazalon/smartdoc15-ch1-dataset. A page counts as found when what was found and what is there share
more than 95 parts of 100 of their area, once laid flat.
