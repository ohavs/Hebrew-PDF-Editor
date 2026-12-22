//! Open documents and everything done to them. Runs on the engine thread only.

use std::collections::{BTreeMap, HashMap, VecDeque};
use std::ffi::{c_int, c_ulong, c_void, CString};
use std::path::PathBuf;
use std::rc::Rc;

use serde::{Deserialize, Serialize};
use subsetter::GlyphRemapper;

use crate::ffi::{self, Matrix, Pdfium};
use crate::layout::{self, Layout, TextStyle};
use crate::{fontname, DocId, Error, Image};

pub const A4: (f64, f64) = (595.0, 842.0);
/// Parsed pages kept around; reparsing one costs more than drawing it.
const OPEN_PAGES: usize = 12;
/// Beyond this a page bitmap could exhaust memory on a phone.
const MAX_SIDE: u32 = 8192;
const MAX_PIXELS: f64 = 40_000_000.0;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct PageSize {
    pub width: f32,
    pub height: f32,
}

/// Points from the page's top-left corner, as displayed.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SearchHit {
    pub page: u32,
    pub rects: Vec<Rect>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct TextBox {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub text: String,
    pub style: TextStyle,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InkStyle {
    pub color: [u8; 3],
    pub width: f32,
    #[serde(default = "opaque")]
    pub opacity: f32,
    /// Highlighter: text underneath stays black.
    #[serde(default)]
    pub multiply: bool,
}

fn opaque() -> f32 {
    1.0
}

pub struct State {
    pdfium: Rc<Pdfium>,
    docs: HashMap<DocId, Document>,
    next: DocId,
}

impl State {
    pub fn new(dirs: &[PathBuf]) -> Result<Self, Error> {
        Ok(Self { pdfium: Rc::new(Pdfium::load(dirs)?), docs: HashMap::new(), next: 1 })
    }

    pub fn open(&mut self, bytes: Vec<u8>, password: Option<&str>) -> Result<DocId, Error> {
        let password = password.map(|p| CString::new(p).map_err(|_| Error::Password)).transpose()?;
        let handle = unsafe {
            (self.pdfium.FPDF_LoadMemDocument64)(
                bytes.as_ptr().cast(),
                bytes.len(),
                password.as_ref().map_or(std::ptr::null(), |p| p.as_ptr()),
            )
        };
        if handle.is_null() {
            return Err(match unsafe { (self.pdfium.FPDF_GetLastError)() } {
                ffi::ERR_PASSWORD => Error::Password,
                _ => Error::BadFile,
            });
        }
        self.insert(handle, bytes)
    }

    pub fn create(&mut self) -> Result<DocId, Error> {
        let handle = unsafe { (self.pdfium.FPDF_CreateNewDocument)() };
        if handle.is_null() {
            return Err(Error::Pdfium("create a document"));
        }
        let id = self.insert(handle, Vec::new())?;
        self.doc(id)?.append_page(A4.0, A4.1)?;
        Ok(id)
    }

    fn insert(&mut self, handle: ffi::Doc, bytes: Vec<u8>) -> Result<DocId, Error> {
        let id = self.next;
        self.next += 1;
        self.docs.insert(
            id,
            Document { pdfium: self.pdfium.clone(), handle, pages: VecDeque::new(), _bytes: bytes },
        );
        Ok(id)
    }

    pub fn doc(&mut self, id: DocId) -> Result<&mut Document, Error> {
        self.docs.get_mut(&id).ok_or(Error::NoDocument)
    }

    pub fn close(&mut self, id: DocId) {
        self.docs.remove(&id);
    }
}

struct OpenPage {
    index: u32,
    handle: ffi::Page,
    /// Has objects not yet written into the page's content stream. They already
    /// show and can be searched; writing them makes PDFium walk the *whole*
    /// document, so that waits until the page is put away or the file is saved.
    dirty: bool,
}

pub struct Document {
    pdfium: Rc<Pdfium>,
    handle: ffi::Doc,
    /// Most recently used last.
    pages: VecDeque<OpenPage>,
    /// PDFium reads from this buffer for as long as the document is open.
    _bytes: Vec<u8>,
}

impl Drop for Document {
    fn drop(&mut self) {
        for page in self.pages.drain(..) {
            unsafe { (self.pdfium.FPDF_ClosePage)(page.handle) };
        }
        unsafe { (self.pdfium.FPDF_CloseDocument)(self.handle) };
    }
}

impl Document {
    fn count(&self) -> u32 {
        unsafe { (self.pdfium.FPDF_GetPageCount)(self.handle) }.max(0) as u32
    }

    pub fn append_page(&mut self, width: f64, height: f64) -> Result<u32, Error> {
        let index = self.count();
        let page = unsafe { (self.pdfium.FPDFPage_New)(self.handle, index as c_int, width, height) };
        if page.is_null() {
            return Err(Error::Pdfium("add a page"));
        }
        self.remember(index, page)?;
        Ok(index)
    }

    fn remember(&mut self, index: u32, handle: ffi::Page) -> Result<(), Error> {
        self.pages.push_back(OpenPage { index, handle, dirty: false });
        if self.pages.len() > OPEN_PAGES {
            // Written before it is let go: a failure here must not lose edits.
            self.write_out(0)?;
            if let Some(old) = self.pages.pop_front() {
                unsafe { (self.pdfium.FPDF_ClosePage)(old.handle) };
            }
        }
        Ok(())
    }

    fn write_out(&mut self, at: usize) -> Result<(), Error> {
        let page = &mut self.pages[at];
        if page.dirty {
            if unsafe { (self.pdfium.FPDFPage_GenerateContent)(page.handle) } == 0 {
                return Err(Error::Pdfium("update the page"));
            }
            page.dirty = false;
        }
        Ok(())
    }

    fn page(&mut self, index: u32) -> Result<ffi::Page, Error> {
        if let Some(at) = self.pages.iter().position(|p| p.index == index) {
            let entry = self.pages.remove(at).ok_or(Error::NoPage(index))?;
            let handle = entry.handle;
            self.pages.push_back(entry);
            return Ok(handle);
        }
        if index >= self.count() {
            return Err(Error::NoPage(index));
        }
        let page = unsafe { (self.pdfium.FPDF_LoadPage)(self.handle, index as c_int) };
        if page.is_null() {
            return Err(Error::Pdfium("read the page"));
        }
        self.remember(index, page)?;
        Ok(page)
    }

    fn size(&self, index: u32) -> Result<PageSize, Error> {
        let mut size = ffi::SizeF::default();
        let ok = unsafe { (self.pdfium.FPDF_GetPageSizeByIndexF)(self.handle, index as c_int, &mut size) };
        if ok == 0 || size.width <= 0.0 || size.height <= 0.0 {
            return Err(Error::NoPage(index));
        }
        Ok(PageSize { width: size.width, height: size.height })
    }

    pub fn sizes(&self) -> Result<Vec<PageSize>, Error> {
        // One damaged page should not stop the rest from opening.
        let fallback = PageSize { width: A4.0 as f32, height: A4.1 as f32 };
        Ok((0..self.count()).map(|i| self.size(i).unwrap_or(fallback)).collect())
    }

    pub fn render(&mut self, index: u32, width: u32) -> Result<Image, Error> {
        let size = self.size(index)?;
        let ratio = f64::from(size.height) / f64::from(size.width);
        let mut w = f64::from(width.clamp(1, MAX_SIDE));
        if w * ratio > f64::from(MAX_SIDE) {
            w = f64::from(MAX_SIDE) / ratio;
        }
        if w * w * ratio > MAX_PIXELS {
            w = (MAX_PIXELS / ratio).sqrt();
        }
        let w = w.max(1.0) as u32;
        let h = ((f64::from(w) * ratio).round() as u32).max(1);
        let page = self.page(index)?;

        // Pixels start at 64 so they stay aligned; the format allows the gap.
        const OFFSET: usize = 64;
        let mut bmp = vec![0u8; OFFSET + w as usize * h as usize * 4];
        let total = bmp.len() as u32;
        bmp[0..2].copy_from_slice(b"BM");
        bmp[2..6].copy_from_slice(&total.to_le_bytes());
        bmp[10..14].copy_from_slice(&(OFFSET as u32).to_le_bytes());
        bmp[14..18].copy_from_slice(&40u32.to_le_bytes());
        bmp[18..22].copy_from_slice(&(w as i32).to_le_bytes());
        // Negative height means the rows run top to bottom.
        bmp[22..26].copy_from_slice(&(-(h as i32)).to_le_bytes());
        bmp[26..28].copy_from_slice(&1u16.to_le_bytes());
        bmp[28..30].copy_from_slice(&32u16.to_le_bytes());
        bmp[34..38].copy_from_slice(&(total - OFFSET as u32).to_le_bytes());

        let p = &self.pdfium;
        let (iw, ih) = (w as c_int, h as c_int);
        unsafe {
            let scan = bmp.as_mut_ptr().add(OFFSET).cast();
            let bitmap = (p.FPDFBitmap_CreateEx)(iw, ih, ffi::BITMAP_BGRX, scan, iw * 4);
            if bitmap.is_null() {
                return Err(Error::Pdfium("allocate the page image"));
            }
            (p.FPDFBitmap_FillRect)(bitmap, 0, 0, iw, ih, 0xFFFF_FFFF);
            (p.FPDF_RenderPageBitmap)(bitmap, page, 0, 0, iw, ih, 0, ffi::RENDER_ANNOT);
            (p.FPDFBitmap_Destroy)(bitmap);
        }
        Ok(Image { width: w, height: h, bmp })
    }

    pub fn text(&mut self, index: u32) -> Result<String, Error> {
        let page = self.page(index)?;
        let text = TextPage::load(&self.pdfium, page)?;
        Ok(text.all())
    }

    pub fn search(&mut self, index: u32, query: &str) -> Result<Vec<SearchHit>, Error> {
        let page = self.page(index)?;
        let to_page = self.display_to_page(index, page)?;
        let text = TextPage::load(&self.pdfium, page)?;
        let query: Vec<u16> = query.trim().encode_utf16().chain([0]).collect();
        let p = &self.pdfium;
        let mut hits = Vec::new();
        unsafe {
            let search = (p.FPDFText_FindStart)(text.handle, query.as_ptr(), 0, 0);
            if search.is_null() {
                return Ok(hits);
            }
            while (p.FPDFText_FindNext)(search) != 0 {
                let start = (p.FPDFText_GetSchResultIndex)(search);
                let count = (p.FPDFText_GetSchCount)(search);
                let mut rects = Vec::new();
                for i in 0..(p.FPDFText_CountRects)(text.handle, start, count) {
                    let (mut l, mut t, mut r, mut b) = (0.0, 0.0, 0.0, 0.0);
                    if (p.FPDFText_GetRect)(text.handle, i, &mut l, &mut t, &mut r, &mut b) != 0 {
                        rects.push(to_page.rect_to_display(l, t, r, b));
                    }
                }
                hits.push(SearchHit { page: index, rects });
            }
            (p.FPDFText_FindClose)(search);
        }
        Ok(hits)
    }

    /// How displayed coordinates (top-left origin, rotation applied) map onto
    /// the page's own. PDFium answers in whole pixels, so probe a long way out.
    fn display_to_page(&self, index: u32, page: ffi::Page) -> Result<Affine, Error> {
        let size = self.size(index)?;
        const FINE: f64 = 1000.0;
        let w = (f64::from(size.width) * FINE) as c_int;
        let h = (f64::from(size.height) * FINE) as c_int;
        let probe = |x: c_int, y: c_int| {
            let (mut px, mut py) = (0.0, 0.0);
            unsafe { (self.pdfium.FPDF_DeviceToPage)(page, 0, 0, w, h, 0, x, y, &mut px, &mut py) };
            (px, py)
        };
        let origin = probe(0, 0);
        let along_x = probe(w, 0);
        let along_y = probe(0, h);
        let (sw, sh) = (f64::from(size.width), f64::from(size.height));
        Ok(Affine {
            a: (along_x.0 - origin.0) / sw,
            b: (along_x.1 - origin.1) / sw,
            c: (along_y.0 - origin.0) / sh,
            d: (along_y.1 - origin.1) / sh,
            e: origin.0,
            f: origin.1,
        })
    }

    pub fn add_text(&mut self, index: u32, text: &TextBox) -> Result<Vec<char>, Error> {
        let mut layout = layout::layout(&text.text, &text.style, text.width)?;
        if layout.glyphs.is_empty() {
            return Err(Error::Empty);
        }
        let font = self.embed(&text.style, [&layout])?;
        self.place(index, &layout, &font, text.x, text.y)?;
        Ok(std::mem::take(&mut layout.missing))
    }

    /// Embed just the glyphs these layouts use. All must share `style`.
    pub(crate) fn embed<'a>(
        &self, style: &TextStyle, layouts: impl IntoIterator<Item = &'a Layout>,
    ) -> Result<EmbeddedFont, Error> {
        // A PDF font maps each code to one string, so a glyph standing for two
        // different strings needs two codes.
        let mut codes: HashMap<(u16, String), u32> = HashMap::new();
        let mut unicode: BTreeMap<u32, String> = BTreeMap::new();
        let mut cid_to_gid: Vec<u8> = vec![0, 0];
        let mut remapper = GlyphRemapper::new();
        for glyph in layouts.into_iter().flat_map(|l| &l.glyphs) {
            let key = (glyph.id, glyph.text.clone());
            if codes.contains_key(&key) {
                continue;
            }
            let code = (cid_to_gid.len() / 2) as u32;
            if code > 0xFFFF {
                return Err(Error::Font("too many different characters"));
            }
            cid_to_gid.extend(remapper.remap(glyph.id).to_be_bytes());
            unicode.insert(code, glyph.text.clone());
            codes.insert(key, code);
        }
        let weight = (subsetter::Tag::new(b"wght"), style.weight());
        let data = subsetter::subset_with_variations(style.family.data(), 0, &[weight], &remapper)
            .map_err(|_| Error::Font("could not subset"))?;
        let cmap = CString::new(to_unicode(&unicode)).map_err(|_| Error::Font("bad character map"))?;
        let data = fontname::tag(&data, style.family.name(), &[cmap.as_bytes(), &cid_to_gid])
            .ok_or(Error::Font("could not name the subset"))?;
        let handle = unsafe {
            (self.pdfium.FPDFText_LoadCidType2Font)(
                self.handle,
                data.as_ptr(),
                data.len() as u32,
                cmap.as_ptr(),
                cid_to_gid.as_ptr(),
                cid_to_gid.len() as u32,
            )
        };
        if handle.is_null() {
            return Err(Error::Pdfium("embed the font"));
        }
        Ok(EmbeddedFont { pdfium: self.pdfium.clone(), handle, codes, size: style.size, color: style.color })
    }

    pub(crate) fn place(
        &mut self, index: u32, layout: &Layout, font: &EmbeddedFont, x: f32, y: f32,
    ) -> Result<(), Error> {
        let page = self.page(index)?;
        let map = self.display_to_page(index, page)?;
        let p = &self.pdfium;
        let [r, g, b] = font.color.map(u32::from);
        // PDFium cannot nudge glyphs inside a text object, so start a new one
        // wherever kerning or a vowel point leaves the font's own spacing.
        let tolerance = font.size * 0.002;
        let mut start = 0;
        while start < layout.glyphs.len() {
            let first = &layout.glyphs[start];
            let mut pen = first.x;
            let mut run = Vec::new();
            for glyph in &layout.glyphs[start..] {
                if (glyph.x - pen).abs() > tolerance || (glyph.y - first.y).abs() > tolerance {
                    break;
                }
                run.push(font.codes[&(glyph.id, glyph.text.clone())]);
                pen += glyph.advance;
            }
            start += run.len();
            let matrix = map.at(f64::from(x + first.x), f64::from(y + first.y));
            unsafe {
                let object = (p.FPDFPageObj_CreateTextObj)(self.handle, font.handle, font.size);
                if object.is_null() {
                    return Err(Error::Pdfium("create text"));
                }
                if (p.FPDFText_SetCharcodes)(object, run.as_ptr(), run.len()) == 0 {
                    (p.FPDFPageObj_Destroy)(object);
                    return Err(Error::Pdfium("set text"));
                }
                (p.FPDFPageObj_SetFillColor)(object, r, g, b, 255);
                (p.FPDFPageObj_SetMatrix)(object, &matrix);
                (p.FPDFPage_InsertObject)(page, object);
            }
        }
        self.mark_dirty(index);
        Ok(())
    }

    pub fn add_ink(&mut self, index: u32, points: &[[f32; 2]], style: &InkStyle) -> Result<(), Error> {
        let Some((&first, rest)) = points.split_first() else { return Err(Error::Empty) };
        let page = self.page(index)?;
        let map = self.display_to_page(index, page)?;
        let p = &self.pdfium;
        let at = |q: [f32; 2]| map.point(f64::from(q[0]), f64::from(q[1]));
        let [r, g, b] = style.color.map(u32::from);
        unsafe {
            let (x, y) = at(first);
            let path = (p.FPDFPageObj_CreateNewPath)(x, y);
            if path.is_null() {
                return Err(Error::Pdfium("create a stroke"));
            }
            // Curve through the midpoints, exactly as the live preview draws it.
            let mut from = first;
            for pair in rest.windows(2) {
                let (control, to) = (pair[0], midpoint(pair[0], pair[1]));
                let c1 = at(lerp(from, control, 2.0 / 3.0));
                let c2 = at(lerp(to, control, 2.0 / 3.0));
                let end = at(to);
                (p.FPDFPath_BezierTo)(path, c1.0, c1.1, c2.0, c2.1, end.0, end.1);
                from = to;
            }
            // A tap is a zero-length line, which round caps turn into a dot.
            let end = at(rest.last().copied().unwrap_or(first));
            (p.FPDFPath_LineTo)(path, end.0, end.1);
            (p.FPDFPath_SetDrawMode)(path, 0, 1);
            let alpha = (style.opacity.clamp(0.0, 1.0) * 255.0) as u32;
            (p.FPDFPageObj_SetStrokeColor)(path, r, g, b, alpha);
            (p.FPDFPageObj_SetStrokeWidth)(path, style.width);
            (p.FPDFPageObj_SetLineCap)(path, 1);
            (p.FPDFPageObj_SetLineJoin)(path, 1);
            if style.multiply {
                (p.FPDFPageObj_SetBlendMode)(path, c"Multiply".as_ptr());
            }
            (p.FPDFPage_InsertObject)(page, path);
        }
        self.mark_dirty(index);
        Ok(())
    }

    fn mark_dirty(&mut self, index: u32) {
        if let Some(page) = self.pages.iter_mut().find(|p| p.index == index) {
            page.dirty = true;
        }
    }

    pub fn save(&mut self) -> Result<Vec<u8>, Error> {
        for at in 0..self.pages.len() {
            self.write_out(at)?;
        }
        #[repr(C)]
        struct Sink {
            base: ffi::FileWrite,
            out: Vec<u8>,
        }
        unsafe extern "C" fn write(this: *mut ffi::FileWrite, data: *const c_void, size: c_ulong) -> c_int {
            // SAFETY: `this` is the first field of the Sink passed to PDFium below.
            let sink = &mut *this.cast::<Sink>();
            sink.out.extend_from_slice(std::slice::from_raw_parts(data.cast(), size as usize));
            1
        }
        let mut sink = Sink { base: ffi::FileWrite { version: 1, write_block: write }, out: Vec::new() };
        let sink_ptr: *mut Sink = &mut sink;
        let ok = unsafe { (self.pdfium.FPDF_SaveAsCopy)(self.handle, sink_ptr.cast(), ffi::SAVE_NO_INCREMENTAL) };
        if ok == 0 || sink.out.is_empty() {
            return Err(Error::Pdfium("save the document"));
        }
        Ok(sink.out)
    }
}

pub(crate) struct EmbeddedFont {
    pdfium: Rc<Pdfium>,
    handle: ffi::Font,
    codes: HashMap<(u16, String), u32>,
    size: f32,
    color: [u8; 3],
}

impl Drop for EmbeddedFont {
    fn drop(&mut self) {
        // Releases our handle; the document keeps the font itself.
        unsafe { (self.pdfium.FPDFFont_Close)(self.handle) };
    }
}

struct TextPage<'a> {
    pdfium: &'a Pdfium,
    handle: ffi::TextPage,
}

impl<'a> TextPage<'a> {
    fn load(pdfium: &'a Pdfium, page: ffi::Page) -> Result<Self, Error> {
        let handle = unsafe { (pdfium.FPDFText_LoadPage)(page) };
        if handle.is_null() {
            return Err(Error::Pdfium("read the page's text"));
        }
        Ok(Self { pdfium, handle })
    }

    fn all(&self) -> String {
        unsafe {
            let count = (self.pdfium.FPDFText_CountChars)(self.handle).max(0);
            let mut buffer = vec![0u16; count as usize + 1];
            let written = (self.pdfium.FPDFText_GetText)(self.handle, 0, count, buffer.as_mut_ptr());
            String::from_utf16_lossy(&buffer[..(written.max(1) - 1) as usize])
        }
    }
}

impl Drop for TextPage<'_> {
    fn drop(&mut self) {
        unsafe { (self.pdfium.FPDFText_ClosePage)(self.handle) };
    }
}

struct Affine {
    a: f64,
    b: f64,
    c: f64,
    d: f64,
    e: f64,
    f: f64,
}

impl Affine {
    fn point(&self, x: f64, y: f64) -> (f32, f32) {
        ((self.a * x + self.c * y + self.e) as f32, (self.b * x + self.d * y + self.f) as f32)
    }

    /// Upright content at a displayed point: glyph space grows upwards while
    /// displayed space grows down, hence the flipped second axis.
    fn at(&self, x: f64, y: f64) -> Matrix {
        let (e, f) = self.point(x, y);
        Matrix { a: self.a as f32, b: self.b as f32, c: -self.c as f32, d: -self.d as f32, e, f }
    }

    fn rect_to_display(&self, l: f64, t: f64, r: f64, b: f64) -> Rect {
        let det = self.a * self.d - self.b * self.c;
        let back = |x: f64, y: f64| {
            let (x, y) = (x - self.e, y - self.f);
            ((self.d * x - self.c * y) / det, (self.a * y - self.b * x) / det)
        };
        let (p, q) = (back(l, t), back(r, b));
        Rect {
            x: p.0.min(q.0) as f32,
            y: p.1.min(q.1) as f32,
            width: (p.0 - q.0).abs() as f32,
            height: (p.1 - q.1).abs() as f32,
        }
    }
}

fn lerp(a: [f32; 2], b: [f32; 2], t: f32) -> [f32; 2] {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

fn midpoint(a: [f32; 2], b: [f32; 2]) -> [f32; 2] {
    lerp(a, b, 0.5)
}

/// The table that lets readers copy and search the text.
fn to_unicode(map: &BTreeMap<u32, String>) -> String {
    let mut out = String::from(
        "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n\
         /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n\
         /CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n\
         1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n",
    );
    let entries: Vec<_> = map.iter().filter(|(_, text)| !text.is_empty()).collect();
    for chunk in entries.chunks(100) {
        out.push_str(&format!("{} beginbfchar\n", chunk.len()));
        for (code, text) in chunk {
            let hex: String = text.encode_utf16().map(|u| format!("{u:04X}")).collect();
            out.push_str(&format!("<{code:04X}> <{hex}>\n"));
        }
        out.push_str("endbfchar\n");
    }
    out.push_str("endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n");
    out
}
