# Status

Updated 2026-12-28. Work happens on `claude/native-apps`. 0.6.0 was approved by the user on 2026-12-23: the new name, home and the reading mode below. **Later that day they gave a standing approval: every update of the app is published once the server's checks pass, without asking each time.** It is for the app on Windows and Android. The live website still needs their word each time. 0.5.0 went out earlier the same day. It holds all that was built since 0.3.1: what was described to them as 0.4.0, the tools of 0.5.0 and the lighter half of 0.6.0. What is left of the engine work is heavy and waits for the user: taking the text itself out of a page, which both real text editing and covering without a picture need. OCR waits for their answer too. **On 2026-12-23 they dropped signing with a certificate and the Android widget, and asked for scanning, done as well as it can be: that is what is being built now.**

On 2026-12-23 the user chose the name **PDFresh** and its icon, a page with a mint leaf. See "Name and icon" in CLAUDE.md for what keeps the old name and why. What stays as it was on a computer that is updated: the folder's name, and the name under a taskbar pin until it is pinned again. The live website keeps the old name and icon until they ask. The Windows test updated the published 0.5.0 into it: one app, its documents kept.

On the same day the user asked for these, which are in 0.6.0 as well:

- **Favourites are out, everywhere.** Do not bring them back.
- **No "my documents".** The app does not read the computer's documents, only what was opened in it, so nothing may be called that. Home is "מה פותחים היום?": the way in, then what was opened with the last one large ("ממשיכים לקרוא", its page and a line for how far), and the tools under them. The phone's second tab is "אחרונים".
- **It has to look like a PDF reader first.** Reading comes before tools wherever both are shown.
- **Folders and tags are out too** (their answer: yes, take them off). What an earlier version kept under `filing` and `starred` in the web view's storage is left there and read by nothing.
- **On a PC a document opens to be read** (their answer: yes): no tools row and no pages at the side, only paging, zoom, search and the form. "עריכה" brings the tools and the pages, and puts them away. It is `editing` in the UI store: each open document has its own (`store/tabs.ts`), a new one or one made from Word starts with the tools, and so does whoever takes a tool by its key, the signing tool or "פתח בעורך". The pages at the side are remembered apart for reading and for editing (`sideOpen`). On a phone nothing changed. Tests call `startEditing` before they reach for a tool.

The live website is still the old interface, on the branch `claude/hebrew-pdf-editor-saas-TELeJ`. On 2026-12-23, at the user's request, it got only the fixes: `copyPages.ts` and `lock.ts`, with their tests (`pages-out.spec.ts`, `password.spec.ts`), at 1b35b77. That was for this once: ask before pushing there again.

The release notes are shown by the version that is installed, in a window that opens at its end when they are long. Eleven short lines fit a phone; eighteen did not.

## Where we are: the whole product as an app, redesigned in 0.3.0

After v0.1.0 (a bare test bench) shocked the user, the approved order is: first the existing website's UI and all its tools inside the native shell, with in-app updates; then the Rust engine replaces the old internals tool by tool; the redesign is applied to a complete, working app. Never ship a stripped UI again without saying so up front.

0.2.0 is that first step. The app is built from `src/`, the website's own code; what differs is small and lives in `src/native/` and `app/src-tauri/`.

| What | How |
|---|---|
| Saving | Straight to the Downloads folder, never overwriting. The name is asked inside the app, as on the website |
| Sharing | Android's share screen. On Windows, the web view's own if it has one, else saving |
| Printing | Android's print screen gets the PDF. Both start from the app's own print page. Windows sends the pages as pictures straight to the chosen printer (`print.rs`) |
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
- Windows: installs, opens a PDF it was launched with, saves to Downloads, then updates itself from a locally served signed copy and reopens. Its X closes it; it comes up over a web view that the last run left stuck, starts again when the web view dies, draws the page again when only that dies, and asks and closes when the page is stuck.
- Android emulator: creates a document, saves, shares, prints, opens a PDF from outside, gets one shared from outside, then installs a signed update over itself.

### Waiting for the user

- A PDF of their own made into Word (from 0.10.0) and opened in Word: it was checked in LibreOffice only. The same for Excel (from 0.11.0).
- A page of their own that was photographed and made into a document (from 0.11.0), and from 0.12.0 changed in the editor. Only made-up pages were measured.
- Scanning real pages with their own phone (from 0.7.0): that the camera opens, takes the picture by itself, and that the photograph is a full one and not only what the screen shows.
- 0.2.0 is published (2026-12-22), both signatures checked against the public files. Install it on the PC and the phone. **On the phone, v0.1.0 must be uninstalled first**: it was signed with a test key.
- Paper output of printing, and how it feels on a real phone. Neither can be checked in CI.
- Phase 0's speed numbers and the Acrobat check were never sent. They need v0.1.0's test bench (release v0.1.0, code at commit 21a6fd1), and are only worth asking for when the engine returns to the app.

## Known gaps

- The limits of the old internals still apply (table in PLAN.md section 1): added text is saved as a picture, from 0.12.0 with its words behind it, unseen, so that it is found and copied. "Edit text" covers the old line and writes over it, so the old line is still in the file: **whoever saves, opens the file again and presses that line is given the old words**, and a search finds those. It goes with "edit existing text in the file itself", which the user put aside.
- Flipbook from a URL is still subject to the other site's cross-origin rule, as on the website. The native side could fetch it instead.
- Saving goes to Downloads, or on Windows over the file that was opened (from 0.5.0).
- The Windows installer is not code-signed, so SmartScreen warns on the first install.
- Engine only: reading text back through PDFium, a bracket next to English at the end of a Hebrew line comes back reversed, and words with vowel points are split by line breaks.

## Signing keys

Permanent, generated on 2026-12-22. The user holds a copy; CI reads the Actions secret `APP_SIGNING_KEYS` through `scripts/signing_keys.py`. Never print or commit it. Losing it means no installed app can ever be updated.

- Base64 of a JSON object: `android_keystore_base64` (PKCS12), `android_key_alias`, `android_keystore_password`, `updater_private_key`, `updater_password`.
- Android certificate SHA-256: `3B:5B:8C:A3:A6:33:87:2E:62:29:57:B1:C1:7E:74:1C:86:2D:A8:36:75:F4:EB:FF:60:B7:67:A2:66:23:BB:86`. CI refuses to build with any other.
- The updater's public key is in `updates.rs`.

## The approved design (built in 0.3.0) and what comes next

The user approved the design on 2026-12-22: https://claude.ai/artifact/RS8phpGVo8WaPui9yENhbM, source in `docs/prototype/` (plain files, serve the folder). **It is the reference: match its layout, colours and motion**, except for how tools are shown (below). Do not ask again about what is decided here.

### Corrections by the user during the build (binding, they outrank the prototype)

- **Tools are never a box with a small icon and a caption.** The user called that generic AI design. Every tool is a drawing on paper of what it does (`src/ui/Art.tsx`), standing freely on a wide coloured table (`src/shell/Shelf.tsx`), and it moves under the finger. A new tool needs its own drawing. Icon tiles (`Tic`) were removed everywhere; plain rows use a bare line icon.
- **Sheets on the phone are pulled down from anywhere in them** (`src/ui/usePull.ts`), and scroll normally otherwise.
- **Nothing is lost without a question.** Leaving the editor with work that is in no file asks (`useLeave.ts`; `unsaved` in the store, kept with the session). Deleting a document asks and moves it to a recycle bin for 30 days (`Bin.tsx`, `sessions.ts`); deleting for good asks again. Deleting an object from a page offers "undo" instead of asking. Full storage empties the bin, oldest first, and never drops a document the user has not deleted.

- **The editing tools must feel like Acrobat or Foxit, not like a cheap copy.** They were rewritten in `src/edit/` after 0.3.0 (see "The editing tools" below). PdfCraft (`storytold/pdfcraft`, Rust) is the user's reference for behaviour.
- **Form fields are offered, not forced.** Opening a form asks whether to find its fields, and "no" is remembered. An answer sits exactly in its field.
- **A file opened from outside opens in the document**, never through the home page (`src/native/start.ts`).
- **No sideways scrolling on the phone.** `mobile.spec.ts` checks every screen at 360 px.
- The side menu on a PC shows as many tools as the window has room for, and "all the tools" under them.
- Signatures can be made in the settings too. A message with "undo" shows how long is left to press it, and is not black.
- **Heavy files must open fast and never freeze.** Pages are drawn in a worker (`src/render/`).

### The editing tools (`src/edit/`)

- One gesture machine (`gestures.ts`) listens on the scroll container; one drawing of each object (`ObjectView.tsx`) is used by the screen, and `bake.ts` writes the same geometry to the file. A new kind of object needs all three, and a test that compares the page with the saved file.
- Coordinates are points of the page as displayed, from its top left corner. `bake.ts` turns them into the file's own, for turned and cropped pages.
- Anything of ours that is pressed above the page needs `data-ui`, or the gestures take the press.
- The options of a tool are in one place: a row that is always there, and a panel (a card on a PC, a sheet on the phone) with everything.
- Forms (`src/forms/`) keep the file's own fields: a filled form is still a form when it is saved, each answer with its own drawing. Until 0.3.0 they were flattened.
- Comments are saved as real PDF comments, and those that came with a file can be read by pressing them.

### Reading (`src/read/`)

- `order.ts` turns the pieces of text on a page into lines as they are read: Hebrew from the right, English and numbers inside it kept whole, columns one after the other, tables row by row. `letters.ts` says where each letter stands. Everything else (marking, copying, search, headings, the highlight tool, "edit text") is built on these two, and `reading-order.spec.ts` checks them.
- **What is printed twice is read once** (`src/read/once.ts`), wherever the text of a page is read and in the conversion to Word. Many programs print words again a hair aside to make them bold. Pressing such a line used to bring every word twice (the user, 2026-12-28). The rule compares letters by where they stand, so the copy may be cut into other pieces. In 1,942 pages of real files it took something out of 19, and all of it was copies.
- There is no text layer in the page. What is marked is computed and drawn by us, so a heavy page costs nothing, and phone and PC behave the same. On the phone the system's own text handles are never involved.
- `find.ts` is the search: across lines, without points, one kind of quotation marks and hyphens, and also in what was written here. The list is in the side panel on a PC and under the field on the phone.
- `places.ts`: contents of the file, or headings by their size when it has none; the reader's bookmarks (on the device, by the document's name, not in the file); links.
- `view.ts`: how the document is shown (paper colour, continuous / page by page / two pages, a cover by itself, zoom to the width of the words), kept on the device. It never touches the file, and printing and saving ignore it. In the page-by-page view the other pages are in the DOM with `display: none`, so they measure 0: anything that goes through all pages by their place on the screen has to allow for that.
- `paragraphs.ts` joins lines into paragraphs for the text-only view (`Display.tsx`).
- Class names in `ui.css` are global and short ones are taken (`.tl`, `.ln`, `.grip`, `.left`). Look before adding one. **A word that is a Tailwind class is worse**: the list of contents was `.contents`, which Tailwind makes `display: contents`, so it had no box and did not scroll beside the document until 0.9.1. Two files whose names differ only in case break the Windows build.

### Open documents (`src/store/tabs.ts`)

- The stores hold the document on the screen. The others are parked whole (state, undo, place, pdf.js document), and when they weigh more than 160 MB (40 on a phone) the oldest are let go and opened again from IndexedDB. `park()` before anything that brings another document; `goToTab` to go to one. pdf.js documents are destroyed by `renderer.ts` when they leave the screen, unless they are in `held`.
- The drawing worker holds one document at a time, so going to a tab opens it there again (a third of a second; half for 94 MB).
- **A document is known by its name** (`sessionIdForName`). Until this was written, opening a file again, another file of the same name, or a second "new document" silently replaced unsaved work in the list, in 0.3.0 too. Now `loadPDF` gives a newcomer a number when the name belongs to an open document or to unsaved work, and `fromOutside` recognises the same file by its hash (`origin`) and brings the work back. Never write a session under a name without going through these.
- A screen on its way out is still mounted for 0.4 s, and hears every change of the stores and of the address. It must not act on them: `App` and `Shell` get a `location` that stays as it was, `PrintPage` asks `useIsPresent`. Printing a new document went to the home page because of this; the Android smoke test found it.
- Windows: `tauri-plugin-single-instance`. A second double click hands its file to the running window (`files::open_another`, event `file-waiting`), and the smoke test checks it.
- `src/shell/Finder.tsx`: Ctrl+K, and the magnifying glass on the phone. Other words for tools are in `ALSO`.

### The web view on Windows (`app/src-tauri/src/alive.rs`, from 0.9.1)

- The user met a window that stayed black or white, after updates, and whose X did nothing. It came about on the server with 0.9.0 when the web view of the last run was stuck: Tauri makes the window first and then waits for WebView2 without a limit, and the new app is given the old one's browser process, since both keep their data in one folder. What had stuck it on the user's own computer is not known.
- The X does nothing as soon as the interface asked to be told about closing and then died or hung, because closing is then its own to do. All four cases were seen on 0.9.0.
- So: `before` ends what is left of another run (4 seconds to go by itself, since it may be writing); the window is hidden (`tauri.windows.conf.json`) until `interface_ready`, or 1.5 seconds after there is a web view; without `interface_ready` within 20 seconds the app starts again, three times at most, the last without the graphics card, and then says so; `mind` hears when WebView2's processes die; `closing` asks by a window of Windows' own when the interface does not say `closing_heard`.
- `tauri.windows.conf.json` replaces the whole list of windows, so a change of size in `tauri.conf.json` has to be made there too.

### Taken out by the user

- **A list of every PDF on the device was built and then taken out, by the user's decision on 2026-12-22**: it needed code of its own on each system, a walk over the drives and Android's "access to all files", and dragging a file in or choosing one is enough for them. Do not build it again unless they ask. It is in commit d27d5c9.
- Favourites, folders and tags, on 2026-12-23. They are in commit 5df184e and before it.
- The user would rather go without a feature that is heavy to build and keep. Say what a big one costs before starting it.

### Files with a password (`src/utils/lock.ts`, 0.4.0)

- pdf-lib neither writes encryption nor reads it. Told to `ignoreEncryption`, it copies pages that are still encrypted into a file that no longer says so, and they come out empty: until 0.3.1 that is what saving or merging a protected file did. **Never use `ignoreEncryption`**; the bytes of the open document (`pdfBytes`) may be locked, so take them through `unlock()`, or `useEditedBytes`, which does. A file from outside goes through `openFile` (`PromptDialog.tsx`), which asks for the password.
- `unlock` reads every kind (RC4 40 and 128, AES 128 and 256; either password), `lock` writes AES-256. Checked against `qpdf` in all of them, with and without object streams, 102 combinations. `instanceof EncryptedPDFError` is always false, as pdf-lib is compiled for old browsers.
- A document opened with a password stays closed with it: what is kept on the device, what a page operation makes of it, and what is saved, split, extracted or compressed (`closedAgain`). A merge, and a conversion to another format, do not.

### Tools of 0.5.0

- **Name and details** (`utils/details.ts`, `DetailsPanel.tsx`). A document is known by its name, so another name is another id: `renameDocument` (`useDocuments.ts`) carries the bookmarks and last page along, and the tab. Anything new that is kept by document id must be added to `follow` in `store/library.ts`. Whatever copies pages to a new document calls `carryDetails` next to `carryForm`. The details are written without reloading the document, so undo and page order stay; `readDetails` remembers what was written, as the pdf.js document is still the old one.
- **Crop and size** (`utils/pageSize.ts`, `CropPanel.tsx`). Cropping sets the crop box: hidden, not deleted, and the tool says so. Resizing wraps the content in a scale and moves annotations with it (`moveNotes`). Sides are by the page as it is seen, whatever its `/Rotate`.
- **Several files together** (`BatchPanel.tsx`, tool id `batch`). Everything is made first and saved at the end, so stopping leaves nothing behind. The last password that worked is tried on the next file. Compressing keeps no copy that is not smaller.
- **Shared to the app** (Android, `native/Arrived.tsx`). `Opened.shared` is how many files came together: 0 opened, 1 shared (opens in the document and asks what to do), more go to the `batch` tool. `serve_opened` deletes the file after reading **on Android only**, where it is a copy; on Windows it is the user's own file.

### Copying pages (`src/utils/copyPages.ts`)

- **Never call pdf-lib's `copyPages` directly.** It takes along every page that a link on the copied page leads to: until 0.3.1 a page that was extracted, split off or left after deleting another one carried the content of other pages inside the file, unseen but there for whoever looks. In a long document full of links it ran out of stack and the action failed. Use `copyPages` here, or `withPages` for "this document with these of its pages", which also keeps the form, the details and the table of contents.
- Field answers of pages that are out go too (`pruneFields`). `e2e/pages-out.spec.ts` looks for both in everything the file holds.
- The live website still has this, and the empty pages of protected files, until its branch gets the fixes. That is the user's to decide, as pushing there deploys.

### What a file calls its pages (`src/read/places.ts` `namesOf`, `src/utils/pageLabels.ts`)

Asked for by the user, who works with sets of drawings put together into one file: under the picture of a page, beside its number, its sheet number (the file's page labels) and its name (the outermost line of the contents that begins at the top of the page). Nothing is read from the page itself. A label that is only a number is not shown. Page labels are kept by place and not on the pages, so whatever adds, takes out or moves pages has to go through `withPages` or `keepingLabels`, or the labels end up on other pages. A merged file (`joinContents`, `joinLabels`) has a line for each of its files, by its name, with its own contents under it.

### Messages (`src/components/ui/Toast.tsx`)

The user's rule for a phone: at the bottom, off the page. `floor()` looks for what is at the bottom of the screen (a bar, a low sheet, a button that stays in view) and the message sits on it, so it never lies on a button. Pushed sideways it goes at once, and pushing it never presses its button. On a PC the place stays as it was.

### Scanning (`src/scan/`, from 0.7.0)

Asked for by the user "in the best way there is", to see how exact it can be. All of it happens on the device; no picture leaves it, and it adds 1.2 MB.

- **Finding the page.** A small network of our own (`page.net`, 567 thousand weights, run by `kernel.rs` as WebAssembly in a worker) marks the page, its border and its corners in a picture of 256 dots. `fit.ts` makes four corners of that. Four corners that no rectangle can look like, through any usual lens, count for less (`skew`): sides of two sheets that lie on each other make such a shape. For a photograph that was taken, `find.ts` looks at it in four turned and mirrored ways, then in four more from nearer, and takes the mean of what they say. `edges.ts` then slides every side to where the picture really changes, to parts of a dot, guided by the border that the network marked, so it does not jump to another sheet or to a line that is printed. The less sure the network is, the less far it looks.
- **Straightening** (`flat.ts`). The proportions of the sheet are worked out of the perspective. When the photograph cannot tell how strong the lens is, a page that would be A4 under some usual lens is A4. A side that is bent (`bends`) takes what is near it along.
- **A page that goes on out of the photograph** (from 0.7.1). Its unseen side is not the photograph's edge: that crosses the page anyhow, and the text would lean. `beyond.ts` works out from the sides that are seen how the sheet lies, and draws the unseen side outside the photograph, where the page is white. With one side unseen the text is typically 1.8 degrees off, where the photograph's edge gave 5.3; with two unseen there is not enough to go by, and it is about 6. A line printed on such a page is easily taken for its side, so an outline that touches the photograph's edge has to be surer to be used (`trusted` in `watch.ts`), and else the whole photograph is kept.
- **Cleaning** (`clean.ts`). A second network of the same shape (`light.net`) says how a blank sheet would look lying there, so a shadow is told from something dark that is printed. The page is divided by it. Beside the edge of a shadow the light is read from the paper itself on fine cells (`finer`), as such an edge can be as sharp as print. Looks: colour, gray, ink (one bit for a dot), as photographed.
- **The work** is done by two workers (`scanner.ts`): one looks through the camera, the other makes the pages, so that the camera never waits. Leaving the tool lets them finish first. The last page that was laid flat stays at hand, so another look of it is quick.
- **The camera** (`Camera.tsx`, `watch.ts`) takes the picture by itself once the page is still and the network is sure, and not again until another page is there. A full photograph is asked for (`ImageCapture`), and what the camera shows is taken where that fails.
- Pages wait in the browser's own storage (`keep.ts`) until a file was made of them, so closing the app loses nothing.
- **How exact it is.** Measured with the app's own code on 750 photographs of the SmartDoc 2015 set, drawn anew for this and never trained on. A page counts as found when what was found and what is there share more than 95 parts of 100.

  | | Ours | The common way (edges and outlines) |
  |---|---|---|
  | All five tables | 94.7% | 54.7% |
  | Four ordinary tables | 99% | 68% |
  | The fifth: a white page on other white pages, with a cable, pens and an orange over them | 75% | 0% |

  One of the 750 was badly wrong. Where the network says it is at least 0.7 sure (66% of them) all were right. The proportions of the sheet are within 4% in 95 of 100. On 500 photographs with no page in them the camera would take a picture by itself at 1.4%. Other photographs of the same five tables were used while the rules were tuned, so new places may do a little worse.
  On 250 photographs cut so that part of the page is out of them, more than 5% of what is seen of the page was lost in 5% of them (22% with 0.7.0). The price: only a third of them are cut to the page by themselves, and the rest stay whole, to be cut by hand.
  Tesseract reads sixteen photographed pages with shadows: 41 wrong letters in a hundred as photographed, 0.8 after our cleaning in colour, 1.1 as ink, against 1.8 for a local threshold and 2.4 for the usual "magic colour".
- `scripts/scan/README.md` says how the networks were made and how to measure. **Measure before and after any change to `fit.ts`, `edges.ts`, `find.ts`, `clean.ts` or the networks.**
- Checked on an Android emulator by `android_smoke.sh`, whose camera shows a pattern and not a page. How it does with a real camera only the user can say.

### Reading scans (`src/ocr/`, from 0.8.0)

Printed Hebrew and English in a page that is only a picture, read on the device. It adds 1.6 MB to the app. Handwriting is not read.

- **Two readings made one** (`words.ts`). Tesseract, as WebAssembly, reads each page twice, in two workers at once: with the Hebrew model and with the English one. The Hebrew model is good at Hebrew and drops digits and English; both in one reading, the usual way, get 94 words of 100. So each word is taken from the model that is the surer of it. An address or a number that the Hebrew model made something odd of is cut out and read again from near.
- **Before that, the drawn lines are taken out** (`rules.ts`): a thin line of a table was taken for a part of the words beside it, and the whole row was misread. **After it, a last ם that was read as ס** is mended by the Hebrew model's own dictionary (`dictionary.ts`).
- **The words are written into the file, unseen, where they are on the picture** (`layer.ts`), as every scanner's program does: any reader can search, mark and copy them. Each Hebrew word is written from left to right, as it stands on paper, which is what readers expect. The letter in the font has a size but no surface, as Chrome leaves out what has no size.
- **What is scanned in the app has its words from the start.** They are read while the pages are looked at (`scan/words.ts`), not while the camera is on. Whoever does not want to wait at the end saves without the rest.
- **A document that came from outside** is read by the tool "זיהוי טקסט", or by the button that a search shows when there is no text to search (`document.ts`). It goes on while the document is read or edited, and what is done meanwhile stays: the open document is not loaded again, it only takes its words from the newer file (`hasMoreText` in `edit/pageText.ts`). A page counts as a picture when it has no letters, or hardly any and one picture that takes most of it. A page that lies on its side is tried the other ways round.
- **So a printed line of a scan can be corrected** with "ערוך טקסט", like any other line. It is the first step of the last item on the list.
- Measured on made-up documents in twelve typefaces: 99.2 words of 100 right from a phone's photograph, 98.8 from an office scanner (98.5 and 98.1 before 0.11.0). `scripts/read/README.md` says how. **Measure before and after any change to `words.ts` or `rules.ts`.**

### PDF to Word (`src/layout/`, from 0.10.0)

The first half of the last item on the list: a page is made again as a document that a person could have written, and it looks as it did. It is built from what is printed on the page, on the device, with no service and no model.

- **The way through.** `drawn.ts` walks the page's operations for lines, boxes, pictures, colours and the room of each stretch of text. `page.ts` makes the page of them: `partsOf` gives each run its look, `layoutOf` finds tables, columns, pictures and backgrounds. `tables.ts` finds tables with lines and without. `text.ts` makes paragraphs, tabs and lists of lines. `turned.ts` takes text on its side, text aslant, side bars and whatever keeps a place of its own. `notes.ts` takes footnotes. `document.ts` goes over all the pages: what is on every page becomes a head or a foot with a page number that counts, a table or a paragraph that goes on to the next page is one, sizes become headings. `docx.ts` writes the file, `shots.ts` draws the pictures, and `word.ts` is what the tool calls.
- **What cannot be made again stays as a picture**, never as a mess: charts with their words, drawings, a watermark aslant (behind the text), a page whose letters say nothing or that was only scanned.
- **Words that were read from a scan are not seen on the page** (`Drawn.unseen`). On a scan they stand for its picture, which is left out; on any other page they are left out, as the picture says them. Without this every scan came out written twice. What else is on a scan is found in the picture: see "A scan made again".
- **Rules of Word to know.** With `compatibilityMode` 15 spaces in justified lines are narrowed, with 14 they are not, so the file is given the one that its original did. No sheet is longer than 1584 points, so larger ones are made smaller whole. Text boxes are `wps:wsp`. LibreOffice loses turned cells in tables from right to left, however they are written, and keeps them in tables from left to right: it is taken for its own fault, and was not seen in Word itself.
- **A typeface that Word does not have** is written in one that it has, with the letters made as wide as they were (`fonts.ts`, `widths.ts`). One that is installed on this device stays.
- **Measuring** needs LibreOffice and is done by hand: `scripts/convert/documents.cjs` makes documents, `round.sh` takes them to Word and back and says how far the words went, `structure.ts` says how many cells, headings, lists and spans came out right. **Measure before and after any change here**: a rule for lines to write on that reached a fifth of a letter lower broke six tables of 39, and no test in the browser saw it.
- Measured on 2026-12-24, by LibreOffice: 119 made-up documents in many typefaces all have as many pages as they had, with 94 to 98 words of 100 within 6 points of their place. In the 91 of them that were checked for structure all 1,332 cells are right. Of 300 real files of others 285 were made, and nearly all the rest are locked or damaged. Their words are nearly all there (0.2 and 0.6 of 100 lost in two of the three parts; 14 in the third, nearly all of them of one file whose letters cannot be read). **Where they stand is worse than in the made-up ones**: of 31 sample files 23 have as many pages as they had, and long papers set in TeX drift by some lines.
- **Nobody has opened these files in Word itself yet.** See "Waiting for the user".

### PDF to Excel (`excel.ts`, `xlsx.ts`, `values.ts` in `src/layout/`, from 0.11.0)

The same pages as for Word, written as sheets. A table that goes on over some pages is one sheet, and what is written between tables stands between them. A Hebrew sheet begins at the right.

- **What is a number is a number** (`values.ts`), so that it can be counted with: sums with their sign, parts of a hundred, dates (day or month first is told by the dates that can be only one of the two) and times. What only looks like one stays text: telephones, identity numbers, a number that begins with 0.
- **Excel repairs or refuses a file for little things**: the order of elements, merged cells that lie over each other, cells that are not in order, sheet names that are the same or longer than 31 letters, more than 32,767 letters in a cell. `xlsx.ts` keeps to these.
- Pictures are not taken along yet. Measured with `scripts/convert/excel.py`.

### A scan made again (`scanned.ts`, `strokes.ts`, `marks.ts` in `src/layout/`, from 0.11.0)

The user's wish of 2026-12-24, for print and with nothing leaving the device: a page of paper becomes the same document, to be edited. Handwriting is not read; it stays a picture where it is.

- **The way through.** `seenOn` draws the page level, and makes of its picture what a printed page says of itself: words with a size, weight and colour, lines, coloured boxes, pictures. From there on it is the same code as for any PDF.
- **`strokes.ts`** measures each word that was read: how high its letters are, how thick, in which colour and on which ground; whether the page is set in letters with feet. All words of a line, and of a page's few kinds of lines, are given one size.
- **`marks.ts`** finds the lines, the coloured boxes and the drawings. What was not read stays a picture in its place, so nothing is lost. A stain or a shadow is not a picture: it has no edge.
- **The letters are Arial or Times New Roman**, made as wide as they were. A typeface cannot be told from a scan for certain.
- **Pages that nobody read are read first** (`readFirst` in `ocr/document.ts`), by "PDF ל-Word" and "PDF ל-Excel", with a way to stop. The scanner has a button of its own: see "A scan opens in the editor".
- **Reading got better for it** (`src/ocr/`): dark boxes are turned light before the page is read (`ground.ts`); lines that words stand on are taken out (`rules.ts`); both models pass over a digit or a short word that stands alone, so such places are looked for (`missed.ts`), cut out, written some times beside each other and read as one word; the numbers of a list or of a table's first column are told by the ones around them (`listed`, `counted` in `words.ts`).
- **A word or a number that is not sure is read again at two other sizes** (`readAgain`, `countAgain`). What both agree on, and is a word, is taken; a name comes back as it was. The page is the same to the eye when a letter is drawn a hair differently, and the models are not: the server's browser found this. **Measure with variations** of a page (a little turned, moved, pressed), not with one picture.
- **A sum may not lose its point** (`points.ts`): the models pass over the point in 938.00, and 93800 is worse than a word with a wrong letter. The ink between the digits is looked at. It only adds what is missing.
- **Measuring**: `scans.py <documents> <work folder>` makes a phone's photographs and an office scanner's pages of the documents, and reads them; `LOOSE=1` `structure.ts` compares. **Measure before and after any change**, with a set of documents that nothing was tuned on (`documents.cjs` with a new seed).
- Measured on 2026-12-25: the first run on 40 new made-up documents that nothing was tuned on, in twelve typefaces, Hebrew and English:

  | | Phone | Office scanner |
  |---|---|---|
  | Paragraphs right (at least 80 of 100 pairs of letters) | 229 of 231 | 227 of 231 |
  | Headings | 115 of 117 | 117 of 117 |
  | Tables with the right rows and columns | 16 of 16 | 16 of 16 |
  | Cells right | 539 of 544 | 539 of 544 |

  The same kind of documents as PDF files, not scanned: everything right (230 of 230 paragraphs, 522 of 522 cells).
- **What does not come out well**: a pale box or the pale ground of a drawing is taken for paper in a photograph; addresses of mail and names of files between Hebrew words; thin letters set in 9 points or less. Real paper is worse than made-up pages: folds, stamps over text, old printers.

### A scan opens in the editor (`src/layout/editor.ts`, `src/edit/flow.ts`, from 0.12.0)

The user on 2026-12-28: "מסמך Word לעריכה" in the scanner asked for a file's name at once. It has to do its work and then open the editor, so that changes can be made. The file is saved from there, and only then is its name asked, with a choice of Word or PDF.

- **`pagesOf`** makes blank pages with objects on them out of the same layout that goes to Word: a text box for each paragraph (`flow` on it says so), each list mark and each cell; lines and colours of tables, and backgrounds, as shapes that cannot be taken hold of (`fixed`); pictures. A paragraph is given the space between letters with which its lines break where they did. `useMadePages` opens them, always as a document of its own.
- **`spans`** on a text box: stretches of it that look different (bold, colour). They follow their words when the text is changed (`respan`), and a look that is given to the whole box is theirs too. The box is plain while it is typed in.
- **`flowed` makes room.** What is under a paragraph that grew goes down, in its own column; a table's row grows with its fullest cell. Places are always counted from where each piece was made (`Flow.y`) and never from where it is now, so taking the words out brings everything back. What does not go into the page any more takes the empty room in it first, and then the user is told. A piece that was moved by hand stays where it was put (`putBy`). It does not go on to another page.
- **A full page goes on in a new one** (`carriedOn` in `flow.ts`, `goOnNextPage` in `usePageOps.ts`, from 0.12.1). When not everything goes in any more, the message offers it, while the text is written and once more when the writing ends. A message that is still there then has its time started again (`again` on it): up to 0.13.0 it could go in that very moment, and nothing was offered. The place it is parted at is in each column the first piece without a place: a paragraph between two of its lines (`parted`, never a line alone), a table longer than a third of the page between two rows with its lines cut, a shorter one whole. What stands at the foot of the page stays. One press takes it all back, page and all. Measured on 40 made documents, three paragraphs of each page grown until it was full: no word lost, nothing on top of anything. One row that is taller than a page is not parted.
- **To Word** (`writeText`): the boxes are written into a PDF as real text, in a font that is only named, and that is laid out as any PDF. So whatever else was put on the page goes along. In a PDF to keep, a box is a picture as before, with its words behind it.
- **How the words are written.** Hebrew word by word, and English and numbers together, in the order they are read, each where the browser draws it: `standing` in `src/edit/bidi.ts` holds the browser's rules for lines of both (a test compares it with the browser on 1,500 lines). A whole line at once came back in the wrong order from every reader. Where letters are close together a word gives up a little of its width, or the gap is not taken for a space.
- Fonts have to be there before anything is measured (`needFont`). On the website the browser says of a font it never heard of that it is ready, so `ensureAnnotationFonts` is waited for.
- `freeName` gives a number to a name without an ending too: such a document is neither a PDF nor a Word file until it is saved.
- **Measuring:** `scripts/convert/editor.cjs` takes a folder of documents through the editor, and `structure.ts` compares what comes out as it does for the documents themselves. On 2026-12-28, 35 and 40 documents: text 195 of 196 and 230 of 230 paragraphs, all 484 and 522 cells, all 55 and 66 list items: the same as without the editor in between. Run it again after any change to `write.ts`, `bidi.ts`, `layout/editor.ts` or `read/order.ts`.

### Writing with a pen (`src/edit/pen.ts`, from 0.13.0)

- Up to 0.12.1 a stroke of the pen ended where the hand came to rest on the screen, and the hand left marks of its own. Now a touch while the pen writes, or up to 0.7 seconds after it was lifted or hovered, is the hand, and does nothing; so is a touch wider than 60 points once a pen was seen.
- From the first pen on, a finger moves the page while a tool draws (`scrollDown`, since the browser is told to leave the page alone there). It is said once, with a button that lets the finger draw again. Until a pen is seen nothing is different.
- The other end of a pen, where it has one, erases.
- `e2e/pen.spec.ts` presses with a pen and a hand through the browser's own protocol. **Not tried on a real tablet**: in tests the pen comes the way a mouse does, and on Android the way a finger does.
- The signature window is not part of it: its drawing library hears fingers only, and the hand mostly rests beside its small area.

### Other pages, the same objects (`otherPages` in `src/hooks/usePageOps.ts`, from 0.12.1)

- Deleting, copying, adding and reversing pages, pictures and scans added as pages, and taking out marks: the document gets other pages, and **what was put on them is not written into them**. It goes along to where its page is now, in the steps that can be taken back too, and can still be changed. Up to 0.12.0 each of these turned every object into a part of the page: the text of a scanned document became a picture, and Word was no longer offered.
- A tool that gives the document other pages has to use `otherPages`, and tell of each new page which one it was. A page that is there twice has objects of its own, with ids of their own that are the same in every step.
- A link of an object to a page goes on leading to that page (`movedLink`), and to nowhere once it is gone.
- Turning all pages turns them as turning one does. Cropping and changing the size still write the objects into the page; for a document that was made from a scan the user is asked first.
- The answers of a form are still written into the file and read from it again, so there the earlier steps are dropped.
- `e2e/pages-live.spec.ts`: a new tool for pages gets a test there.

### Compressing (`src/utils/shrink.ts`, from 0.5.0)

- Pictures are saved again as JPEG, no finer than the page needs at the chosen dots to an inch, and only if they come out smaller; text and lines are not touched; whatever nothing refers to is left out. Left alone: CMYK, black and white, JPEG 2000, pictures with a colour key or inverted, and anything that only gives another its transparency. Turning pages into pictures is still there as a second way.
- Checked on 14 made files against MuPDF (looks the same, text, links and contents the same) and `qpdf --check`.

### Links (`src/edit/link.ts`, from 0.5.0)

- A link is a field, `link`, on any object, and not an object of its own: words that are marked get a blue underline that carries it. `page:` and a number is a page by its place in the file, before any reordering. Written into the saved file as a link of its own for each line; only http, https, mailto and tel are taken.
- In a question to the user (`promptText`), `note` says what may be written and `hint` what was wrong, in red.

### Saving over the original (`src/native/original.ts`, from 0.5.0)

- Windows only. A file that was double clicked is known to the native side (`save_over`, by the id it was opened with); one that was dropped or picked, to the web view, as a file handle. `on_permission_request` in `lib.rs` lets the web view write to it without a question of its own. Known until the app closes: a document that is opened from the list later is saved to Downloads, as before.
- Before the first writing, what is on the disk goes to the app's recycle bin as "(גרסה קודמת)". That is all there is of "earlier versions", on purpose. What we wrote ourselves gets no copy. If another program changed the file meanwhile, that is asked about.
- An input that opens documents is opened with `pickFor(input)`, not `input.click()`.
- `scripts/windows_smoke.mjs` does it for real, for a file that was opened and one that is dragged in. A headless browser refuses the permission, so `save-over.spec.ts` uses a handle of the browser's own disk.

### Covering (`src/utils/eraseUnder.ts`, from 0.5.0)

- What is under a cover leaves the file: the page becomes a picture of itself at 200 dots to an inch, and with it go notes (their windows and answers too), fields and links under the cover, and the description of the text for reading aloud. The rest of the notes and fields of the page stay. `e2e/erase.spec.ts` looks for each of them in everything the file holds.
- It is one choice for all covers, in the options of the tool, on unless turned off, and read when the file is written. It is not kept on each cover on purpose: the panel would then say one thing while an older cover did another.
- If the picture cannot be made, nothing is saved.
- Whatever takes the text out (Word, Excel, comparing) uses `loadEditedForText`: a covered page still has its text there, without any piece that a cover touches. Up to 0.3.1 covered text went to Word.

### Personal details (`src/privacy/`, tool id `hide`, from 0.9.0)

Finds identity numbers, telephones, e-mail addresses, bank accounts, credit cards and companies in the text, shows each with the words around it, and covers those that are left ticked, with the covers of the covering tool. Also whatever name or word is typed in.

- **What counts** is in `details.ts`, without anything of the page: a name before the number (ת"ז, חשבון), the shape of it, or its last digit, which is worked out of the others. A detail may go on in the next line after a hyphen. Companies are known to all, so they come without a tick.
- **Where the cover lies** (`snap.ts`). A file says where a line begins and ends; between them the letters are put by guess. So the page is drawn, and a cover goes from one gap between words to another. Whole words are always taken: a little too much, never a digit too little. Where print goes on after what was read, so does the cover, until the next gap.
- **In a scan the reading may be a letter off**, and then the name before a number, or its shape, is not what it should be. So there are looser rules after the strict ones, a number that was told on one page is taken on all of them, and nine digits that nothing tells are listed without a tick.
- Measured on made-up documents in twelve typefaces: in 36 with text of their own 47 of 47 found and covered whole. In 80 scanned and photographed pages 146 of 150 found (89% before the looser rules); the four were not read at all. On 32 of those pages 82 of 82 that were found are covered whole. **So a scan has to be looked over by eye, and the tool says so.**
- While something is ticked and not covered there is no saving from the tool (`waiting.ts`), or a file would go out that only looks taken care of.
- It looks in the text only, and says so: names, addresses, handwriting and the fields of a form are for the eye. Pages that are pictures can be read from there first.
- From the same version what is under a cover is not found, marked, copied or shown in "text only" in the open document either (`seenOn` in `read/selection.ts`). Until then a cover hid a line only when it lay on the middle of it.
- A line with a long English address in it, on a Hebrew page, is read from right to left (`wayOfPage`).

### The brief

- One design line for both apps, in the existing colours (white, `#e5e7eb`, black, mint `#d1ffca`, yellow for marks). Heebo. Line icons, no emoji.
- **Phone.** Bottom bar: home, recent, tools, settings. The three favourite tools are **not** in the bar (user's correction): they are three blocks on the home page, with an "all tools" button under them, besides the tools tab. Tool screens: files as cards, dashed "add", large option cards, one wide action button, a result sheet with open, share and print.
- The three blocks start as merge, remove protection, organize, and **follow use**: count finished jobs per tool, stored on the device, recent ones weighing more. Reorder only when the home page is entered, never under the finger.
- **Windows.** Side menu, search on top, tool cards, documents as cards or list, multi-select with an action bar. Editor: document tabs, labelled tools, a context row, thumbnails at the side; the tools and the thumbnails only while editing.
- It is a **PDF reader** as much as an editor. On the phone, tools matter more than the editor.
- A print page of our own on both. Android still shows its own screen to choose the printer. On Windows, printing without the system's window needs native code (list printers, send pages); today the web view prints.
- Motion on everything, "butter smooth". Two springs only, as in the user's Noted app: touch (k 520, c 25) and glide (k 230, c 30), interruptible, a light haptic on each action (native on Android), no sounds, reduced motion respected. The `motion` package is planned; keep its size in check with LazyMotion.

### Order of work

Each version is complete and keeps all 17 tools. Every "engine" item needs phase 1 of PLAN.md first: a document model of an unchanged base file plus a log of operations with stable ids, edits as standard PDF annotations, and a corpus of real files (ask the user for bank, government and scanned examples).

| Version | Content |
|---|---|
| **0.3.0** | The whole new design on the existing tools; print page; follow-use blocks; favourites; default PDF app; resume at the last page |
| **0.3.1** | The user's comments on 0.3.0: new editing engine, heavy files, forms in place, opening straight into the document; most of the reader; several open documents; Ctrl+K; and the fix for unsaved work that was replaced |
| 0.4.0, reader | Done. Out with 0.3.1: select and copy, search with a result list, contents, bookmarks, links, reading modes (night, warm, page by page, two pages, continuous), text only, zoom to the width of the words, several open documents, one search for everything (Ctrl+K). Out with 0.5.0: folders and tags (taken off since), and from 0.5.0 and 0.6.0: a password tool, removing protection with the text kept, pages from another file in the organizer, another tool on a finished file |
| **0.5.0**, tools | Done: crop and resize pages; sharing into a tool; one action on many files; rename and document details. (Merging chosen pages was there already) |
| **0.6.0** | The name PDFresh and its icon; home as a place to open and go on reading; a document on a PC opens to be read; favourites, folders and tags taken out |
| **0.6.1** | Sheet numbers and names under the pictures of the pages, and page labels that go with their pages; messages at the bottom on a phone, pushed aside to close |
| **0.6.2** | A merged file keeps the contents and sheet numbers of its files, each under the file's name |
| **0.7.0** | Scanning: finding the page, straightening, cleaning, the camera |
| **0.7.1** | Scanning a page that is partly out of the photograph: nothing cut off, text straight |
| **0.8.0** | Reading scans: printed Hebrew and English in a picture can be searched, marked, copied and corrected |
| **0.9.0** | Personal details found and covered, in scans too |
| **0.9.1** | The white or black window on Windows; five things the user met: contents that did not scroll, the pages sheet, sharing that asked to save, two in merging |
| **0.10.0** | PDF to Word: the same document again, to be edited |
| **0.11.0** | PDF to Excel with real tables and numbers; a scan or a photograph becomes a Word or Excel document |
| **0.11.1** | Letters that a file prints twice, to look bold, are read once: pressing a line to edit it, copying, searching. A hyphen between a Hebrew letter and a number keeps its place |
| **0.12.0** | A scan opens in the editor as a document of paragraphs, tables and pictures, to be changed there, and is saved as Word or as a PDF. Added text can be found and copied in the saved file. The small pictures of the pages show what was put on them |
| **0.12.1** | What is done to the pages of a document (deleting, copying, adding, turning, reversing) leaves what was written on them as it is, to be changed. A page of a scanned document that is full goes on in a new one |
| **0.13.0** | Writing with a pen: the hand may rest on the screen, and a finger moves the page |
| **0.13.1** | The offer to go on in a new page no longer goes away just as the writing ends |
| Engine, no version yet | Out with 0.5.0: compress without turning pages into pictures; links; save over the original, with the version before it in the bin; covering that removes what is under it, by saving the page as a picture. Left: edit existing text in the file itself; removing covered text while the rest of the page stays text |
| Camera | Scanning is out with 0.7.0 |
| **Maybe later** | Covering that takes out only the words under it, so that the rest of the page stays text. The user on 2026-12-28: put aside for now. **Do not start without their word** |
| **Maybe later** | Quick filling of forms: name, address, telephone and identity number kept on the device only, and put into the fields with a tap. Light. The user on 2026-12-25: put aside for now. **Do not start without their word** |
| **Maybe later** | Reading handwriting. The user on 2026-12-25: not now, keep it as an option, perhaps wanted one day. **Do not start without their word.** Today it stays a picture in its place. If they ask for it: first only examine models that run on the device (open ones for Hebrew handwriting exist, among them heb-ocr and HeOCR; nobody here has tried them), and tell them how many words come out right, how much they weigh and how long a page takes, before anything is built. The sites that hold them (another repository on GitHub, huggingface.co) were closed to the session, so the user has to allow them. A model should be downloaded only by those who turn it on: the whole Android app is 17 MB. A service outside the device is the last choice. **Ask before anything is sent off the device** |

The order is mine, the list is the user's; they may reorder it. Check before promising: certificate signing needs a library chosen.

**Declined for now, do not build:** signing with a certificate and an Android widget (2026-12-23), sync through Google Drive (2026-12-22), signing on the phone for a document that is open on the PC (2026-12-24), a button that saves to a folder of Google Drive, by a window of our own or the system's (2026-12-24: sharing to Drive by hand is enough), a list of every PDF on the device (same day), read aloud, auto-scroll, shapes, ready-made stamps, measuring, creating forms, Bates numbering, attachments inside a PDF, backgrounds and headers, PDF/A, AI summary.
