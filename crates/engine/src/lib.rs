//! The PDF engine behind the desktop and mobile apps.
//!
//! PDFium is not thread-safe, so one thread owns it and everything else talks
//! to that thread through [`Engine`], which is cheap to clone.

mod document;
mod ffi;
mod fontname;
pub mod layout;
mod sample;
mod worker;

pub use document::{InkStyle, PageSize, Rect, SearchHit, TextBox};
pub use layout::{Align, Direction, FontFamily, TextStyle};

use std::path::PathBuf;

pub type DocId = u32;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("could not load the PDF library: {0}")]
    Library(String),
    #[error("password required")]
    Password,
    #[error("the file is not a readable PDF")]
    BadFile,
    #[error("the document is no longer open")]
    NoDocument,
    #[error("page {0} does not exist")]
    NoPage(u32),
    #[error("nothing to draw")]
    Empty,
    #[error("font problem: {0}")]
    Font(&'static str),
    #[error("PDFium could not {0}")]
    Pdfium(&'static str),
    /// A newer render request pushed this one out of the queue.
    #[error("superseded")]
    Superseded,
    #[error("the engine stopped")]
    Stopped,
}

/// A rendered page as a BMP file: PDFium's own pixel order behind a header, so
/// nothing is converted or compressed on the way to the screen.
pub struct Image {
    pub width: u32,
    pub height: u32,
    pub bmp: Vec<u8>,
}

#[derive(Clone)]
pub struct Engine {
    worker: worker::Handle,
}

impl Engine {
    /// `library_dirs` are searched for PDFium before the system loader is asked.
    pub fn start(library_dirs: Vec<PathBuf>) -> Result<Self, Error> {
        Ok(Self { worker: worker::spawn(library_dirs)? })
    }

    pub fn open(&self, bytes: Vec<u8>, password: Option<String>) -> Result<DocId, Error> {
        self.worker.run(move |s| s.open(bytes, password.as_deref()))
    }

    /// A blank A4 document.
    pub fn create(&self) -> Result<DocId, Error> {
        self.worker.run(|s| s.create())
    }

    /// A long Hebrew document for measuring scrolling on a real device.
    pub fn sample(&self, pages: u32) -> Result<DocId, Error> {
        self.worker.run(move |s| sample::build(s, pages))
    }

    pub fn close(&self, doc: DocId) -> Result<(), Error> {
        self.worker.run(move |s| {
            s.close(doc);
            Ok(())
        })
    }

    /// Page sizes in points, as displayed (rotation applied).
    pub fn pages(&self, doc: DocId) -> Result<Vec<PageSize>, Error> {
        self.worker.run(move |s| s.doc(doc)?.sizes())
    }

    /// Render a page `width` pixels wide. The most recent request goes first,
    /// and requests that fall too far behind fail with [`Error::Superseded`].
    pub fn render(&self, doc: DocId, page: u32, width: u32) -> Result<Image, Error> {
        self.worker.render(move |s| s.doc(doc)?.render(page, width))
    }

    pub fn text(&self, doc: DocId, page: u32) -> Result<String, Error> {
        self.worker.run(move |s| s.doc(doc)?.text(page))
    }

    /// Search page by page, so rendering is never blocked for long.
    pub fn search(&self, doc: DocId, query: &str, limit: usize) -> Result<Vec<SearchHit>, Error> {
        let mut hits = Vec::new();
        if query.trim().is_empty() {
            return Ok(hits);
        }
        let pages = self.pages(doc)?.len() as u32;
        for page in 0..pages {
            let query = query.to_owned();
            hits.extend(self.worker.run(move |s| s.doc(doc)?.search(page, &query))?);
            if hits.len() >= limit {
                hits.truncate(limit);
                break;
            }
        }
        Ok(hits)
    }

    /// Write real, searchable text. Returns characters the font could not draw.
    pub fn add_text(&self, doc: DocId, page: u32, text: TextBox) -> Result<Vec<char>, Error> {
        self.worker.run(move |s| s.doc(doc)?.add_text(page, &text))
    }

    /// Draw a freehand stroke through `points` (points, top-left origin).
    pub fn add_ink(&self, doc: DocId, page: u32, points: Vec<[f32; 2]>, style: InkStyle) -> Result<(), Error> {
        self.worker.run(move |s| s.doc(doc)?.add_ink(page, &points, &style))
    }

    pub fn save(&self, doc: DocId) -> Result<Vec<u8>, Error> {
        self.worker.run(move |s| s.doc(doc)?.save())
    }
}
