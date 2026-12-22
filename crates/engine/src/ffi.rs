//! The slice of PDFium's C API this engine uses, bound at runtime.
//!
//! Only the engine thread may call these: PDFium is not thread-safe.

#![allow(non_snake_case)]

use std::ffi::{c_char, c_double, c_float, c_int, c_uint, c_ulong, c_ushort, c_void};
use std::path::{Path, PathBuf};

use crate::Error;

pub type Doc = *mut c_void;
pub type Page = *mut c_void;
pub type Object = *mut c_void;
pub type Font = *mut c_void;
pub type Bitmap = *mut c_void;
pub type TextPage = *mut c_void;
pub type Search = *mut c_void;

#[repr(C)]
#[derive(Default, Clone, Copy)]
pub struct SizeF {
    pub width: c_float,
    pub height: c_float,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Matrix {
    pub a: c_float,
    pub b: c_float,
    pub c: c_float,
    pub d: c_float,
    pub e: c_float,
    pub f: c_float,
}

#[repr(C)]
pub struct FileWrite {
    pub version: c_int,
    pub write_block: unsafe extern "C" fn(*mut FileWrite, *const c_void, c_ulong) -> c_int,
}

pub const BITMAP_BGRX: c_int = 3;
pub const RENDER_ANNOT: c_int = 0x01;
pub const SAVE_NO_INCREMENTAL: c_ulong = 2;
pub const ERR_PASSWORD: c_ulong = 4;

macro_rules! bindings {
    ($( fn $name:ident ( $($arg:ident : $ty:ty),* ) $(-> $ret:ty)?; )*) => {
        pub struct Pdfium {
            $( pub $name: unsafe extern "system" fn($($ty),*) $(-> $ret)?, )*
            _library: libloading::Library,
        }

        impl Pdfium {
            fn bind(library: libloading::Library) -> Result<Self, libloading::Error> {
                // SAFETY: signatures below mirror PDFium's public headers, and the
                // library is stored alongside the pointers so it outlives them.
                unsafe {
                    Ok(Self {
                        $( $name: *library.get(concat!(stringify!($name), "\0").as_bytes())?, )*
                        _library: library,
                    })
                }
            }
        }
    };
}

bindings! {
    fn FPDF_InitLibrary();
    fn FPDF_GetLastError() -> c_ulong;
    fn FPDF_CreateNewDocument() -> Doc;
    fn FPDF_LoadMemDocument64(data: *const c_void, size: usize, password: *const c_char) -> Doc;
    fn FPDF_CloseDocument(doc: Doc);
    fn FPDF_SaveAsCopy(doc: Doc, writer: *mut FileWrite, flags: c_ulong) -> c_int;
    fn FPDF_GetPageCount(doc: Doc) -> c_int;
    fn FPDF_GetPageSizeByIndexF(doc: Doc, index: c_int, size: *mut SizeF) -> c_int;

    fn FPDF_LoadPage(doc: Doc, index: c_int) -> Page;
    fn FPDF_ClosePage(page: Page);
    fn FPDFPage_New(doc: Doc, index: c_int, width: c_double, height: c_double) -> Page;
    fn FPDFPage_GenerateContent(page: Page) -> c_int;
    fn FPDFPage_InsertObject(page: Page, object: Object);
    fn FPDF_DeviceToPage(page: Page, sx: c_int, sy: c_int, w: c_int, h: c_int, rotate: c_int,
        dx: c_int, dy: c_int, px: *mut c_double, py: *mut c_double) -> c_int;

    fn FPDFBitmap_CreateEx(w: c_int, h: c_int, format: c_int, scan: *mut c_void, stride: c_int) -> Bitmap;
    fn FPDFBitmap_FillRect(bitmap: Bitmap, l: c_int, t: c_int, w: c_int, h: c_int, color: c_ulong) -> c_int;
    fn FPDFBitmap_Destroy(bitmap: Bitmap);
    fn FPDF_RenderPageBitmap(bitmap: Bitmap, page: Page, sx: c_int, sy: c_int, w: c_int, h: c_int,
        rotate: c_int, flags: c_int);

    fn FPDFText_LoadPage(page: Page) -> TextPage;
    fn FPDFText_ClosePage(text: TextPage);
    fn FPDFText_CountChars(text: TextPage) -> c_int;
    fn FPDFText_GetText(text: TextPage, start: c_int, count: c_int, out: *mut c_ushort) -> c_int;
    fn FPDFText_CountRects(text: TextPage, start: c_int, count: c_int) -> c_int;
    fn FPDFText_GetRect(text: TextPage, index: c_int, l: *mut c_double, t: *mut c_double,
        r: *mut c_double, b: *mut c_double) -> c_int;
    fn FPDFText_FindStart(text: TextPage, what: *const c_ushort, flags: c_ulong, start: c_int) -> Search;
    fn FPDFText_FindNext(search: Search) -> c_int;
    fn FPDFText_GetSchResultIndex(search: Search) -> c_int;
    fn FPDFText_GetSchCount(search: Search) -> c_int;
    fn FPDFText_FindClose(search: Search);

    fn FPDFText_LoadCidType2Font(doc: Doc, data: *const u8, size: u32, to_unicode: *const c_char,
        cid_to_gid: *const u8, cid_to_gid_size: u32) -> Font;
    fn FPDFFont_Close(font: Font);
    fn FPDFPageObj_CreateTextObj(doc: Doc, font: Font, size: c_float) -> Object;
    fn FPDFText_SetCharcodes(object: Object, codes: *const c_uint, count: usize) -> c_int;

    fn FPDFPageObj_CreateNewPath(x: c_float, y: c_float) -> Object;
    fn FPDFPath_LineTo(path: Object, x: c_float, y: c_float) -> c_int;
    fn FPDFPath_BezierTo(path: Object, x1: c_float, y1: c_float, x2: c_float, y2: c_float,
        x3: c_float, y3: c_float) -> c_int;
    fn FPDFPath_SetDrawMode(path: Object, fill: c_int, stroke: c_int) -> c_int;
    fn FPDFPageObj_SetMatrix(object: Object, matrix: *const Matrix) -> c_int;
    fn FPDFPageObj_SetFillColor(object: Object, r: c_uint, g: c_uint, b: c_uint, a: c_uint) -> c_int;
    fn FPDFPageObj_SetStrokeColor(object: Object, r: c_uint, g: c_uint, b: c_uint, a: c_uint) -> c_int;
    fn FPDFPageObj_SetStrokeWidth(object: Object, width: c_float) -> c_int;
    fn FPDFPageObj_SetLineJoin(object: Object, join: c_int) -> c_int;
    fn FPDFPageObj_SetLineCap(object: Object, cap: c_int) -> c_int;
    fn FPDFPageObj_SetBlendMode(object: Object, mode: *const c_char);
    fn FPDFPageObj_Destroy(object: Object);
}

impl Pdfium {
    /// Look in `dirs` first, then let the system loader resolve the bare name.
    /// On Android the bare name is the one that works: the library lives in the APK.
    pub fn load(dirs: &[PathBuf]) -> Result<Self, Error> {
        let name = if cfg!(windows) {
            "pdfium.dll"
        } else if cfg!(target_os = "macos") {
            "libpdfium.dylib"
        } else {
            "libpdfium.so"
        };
        let mut failure = String::new();
        let candidates = dirs
            .iter()
            .map(|d| d.join(name))
            .filter(|p| p.exists())
            .chain(std::iter::once(Path::new(name).to_path_buf()));
        for path in candidates {
            // SAFETY: loading a library we ship; PDFium has no hazardous initialisers.
            match unsafe { libloading::Library::new(&path) }.and_then(Self::bind) {
                Ok(pdfium) => {
                    unsafe { (pdfium.FPDF_InitLibrary)() };
                    return Ok(pdfium);
                }
                Err(e) => failure = format!("{}: {e}", path.display()),
            }
        }
        Err(Error::Library(failure))
    }
}
