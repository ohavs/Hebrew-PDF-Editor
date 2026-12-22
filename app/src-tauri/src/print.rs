//! Printing on Windows: a picture for each side of paper, straight to the
//! chosen printer. Android prints the PDF through its own screen (`files.rs`).

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::files::Files;
use crate::{blocking, Outcome};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Printer {
    pub name: String,
    pub is_default: bool,
}

#[derive(Deserialize)]
#[cfg_attr(not(windows), allow(dead_code))]
pub struct Job {
    pub printer: String,
    pub title: String,
    pub copies: u32,
    pub color: bool,
    pub duplex: bool,
}

#[tauri::command]
pub async fn list_printers() -> Outcome<Vec<Printer>> {
    blocking(system::printers).await
}

#[tauri::command]
pub async fn print_images(files: State<'_, Files>, ids: Vec<String>, job: Job) -> Outcome<()> {
    let sides = ids.iter().map(|id| files.remove(id)).collect::<Outcome<Vec<_>>>()?;
    blocking(move || {
        let printed = system::print(&sides, &job, None);
        for side in &sides {
            let _ = std::fs::remove_dir_all(side.parent().expect("built with a parent"));
        }
        printed
    })
    .await
}

/// Text as Windows takes it, ending in a zero.
#[cfg(windows)]
pub fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

#[cfg(not(windows))]
mod system {
    use super::{Job, Printer};
    use crate::{Failure, Outcome};
    use std::path::PathBuf;

    pub fn printers() -> Outcome<Vec<Printer>> {
        Ok(Vec::new())
    }
    pub fn print(_: &[PathBuf], _: &Job, _: Option<&str>) -> Outcome<()> {
        Err(Failure("no printers here".into()))
    }
}

#[cfg(windows)]
mod system {
    use std::path::PathBuf;
    use std::ptr::{null, null_mut};

    use windows_sys::Win32::Graphics::Gdi::*;
    use windows_sys::Win32::Graphics::Printing::*;
    use windows_sys::Win32::Storage::Xps::{AbortDoc, EndDoc, EndPage, StartDocW, StartPage, DOCINFOW};
    use zune_jpeg::zune_core::bytestream::ZCursor;
    use zune_jpeg::zune_core::colorspace::ColorSpace;
    use zune_jpeg::zune_core::options::DecoderOptions;
    use zune_jpeg::JpegDecoder;

    use super::{wide, Job, Printer};
    use crate::{Failure, Outcome};

    fn check(ok: bool, what: &str) -> Outcome<()> {
        if ok { Ok(()) } else { Err(Failure(format!("{what}: {}", std::io::Error::last_os_error()))) }
    }

    /// SAFETY: `text` is null or ends in a zero.
    unsafe fn text(text: *const u16) -> String {
        if text.is_null() {
            return String::new();
        }
        let len = (0..).take_while(|&i| *text.add(i) != 0).count();
        String::from_utf16_lossy(std::slice::from_raw_parts(text, len))
    }

    pub fn printers() -> Outcome<Vec<Printer>> {
        let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
        let (mut size, mut count) = (0, 0);
        // SAFETY: the first call only asks for the size; the second fills a
        // buffer of that size, aligned for the structures at its start.
        unsafe {
            EnumPrintersW(flags, null(), 4, null_mut(), 0, &mut size, &mut count);
            if size == 0 {
                return Ok(Vec::new());
            }
            let mut buffer = vec![0u64; size.div_ceil(8) as usize];
            let ok = EnumPrintersW(flags, null(), 4, buffer.as_mut_ptr().cast(), size, &mut size, &mut count);
            check(ok != 0, "listing printers")?;
            let mut name = [0u16; 512];
            let mut len = name.len() as u32;
            let default = if GetDefaultPrinterW(name.as_mut_ptr(), &mut len) != 0 { text(name.as_ptr()) } else { String::new() };
            let found = std::slice::from_raw_parts(buffer.as_ptr().cast::<PRINTER_INFO_4W>(), count as usize);
            Ok(found
                .iter()
                .map(|p| text(p.pPrinterName))
                .map(|name| Printer { is_default: name == default, name })
                .collect())
        }
    }

    /// The printer's own settings, which hold more than the part we know of.
    struct Settings {
        buffer: Vec<u64>,
        printer: Vec<u16>,
    }

    impl Settings {
        fn of(printer: &str) -> Outcome<Self> {
            let printer = wide(printer);
            let mut handle = PRINTER_HANDLE::default();
            // SAFETY: the name ends in a zero, the buffer has the size the
            // driver asked for, and the handle is closed on every path.
            unsafe {
                check(OpenPrinterW(printer.as_ptr(), &mut handle, null()) != 0, "opening the printer")?;
                let size = DocumentPropertiesW(null_mut(), handle, printer.as_ptr(), null_mut(), null(), 0);
                let mut buffer = vec![0u64; (size.max(0) as usize).max(size_of::<DEVMODEW>()).div_ceil(8)];
                let got = DocumentPropertiesW(null_mut(), handle, printer.as_ptr(), buffer.as_mut_ptr().cast(), null(), DM_OUT_BUFFER);
                ClosePrinter(handle);
                check(size > 0 && got >= 0, "reading the printer's settings")?;
                Ok(Self { buffer, printer })
            }
        }

        fn mode(&mut self) -> &mut DEVMODEW {
            // SAFETY: at least a DEVMODEW long, aligned, and filled by the driver.
            unsafe { &mut *self.buffer.as_mut_ptr().cast() }
        }

        fn turn(&mut self, landscape: bool) {
            let mode = self.mode();
            mode.dmFields |= DM_ORIENTATION;
            mode.Anonymous1.Anonymous1.dmOrientation = if landscape { DMORIENT_LANDSCAPE } else { DMORIENT_PORTRAIT } as i16;
        }

        /// Lets the driver settle what it can and cannot do.
        fn settle(&mut self) -> Outcome<()> {
            let mut handle = PRINTER_HANDLE::default();
            let mode = self.buffer.as_mut_ptr().cast::<DEVMODEW>();
            // SAFETY: as in `of`; reading and writing the same buffer is allowed.
            unsafe {
                check(OpenPrinterW(self.printer.as_ptr(), &mut handle, null()) != 0, "opening the printer")?;
                let got = DocumentPropertiesW(null_mut(), handle, self.printer.as_ptr(), mode, mode, DM_IN_BUFFER | DM_OUT_BUFFER);
                ClosePrinter(handle);
                check(got >= 0, "setting the printer up")
            }
        }
    }

    struct Side {
        width: i32,
        height: i32,
        /// Blue, green, red; from the top; lines padded to 4 bytes.
        pixels: Vec<u8>,
    }

    fn read(path: &PathBuf) -> Outcome<Side> {
        let bytes = std::fs::read(path)?;
        let options = DecoderOptions::default().jpeg_set_out_colorspace(ColorSpace::BGR);
        let mut decoder = JpegDecoder::new_with_options(ZCursor::new(&bytes), options);
        let packed = decoder.decode().map_err(|e| Failure(e.to_string()))?;
        let (width, height) = decoder.dimensions().ok_or_else(|| Failure("a picture without a size".into()))?;
        let (line, padded) = (width * 3, (width * 3).next_multiple_of(4));
        let mut pixels = vec![0; padded * height];
        for (from, to) in packed.chunks_exact(line).zip(pixels.chunks_exact_mut(padded)) {
            to[..line].copy_from_slice(from);
        }
        Ok(Side { width: width as i32, height: height as i32, pixels })
    }

    /// As large as the paper takes, in the middle.
    fn draw(dc: HDC, side: &Side) -> Outcome<()> {
        // SAFETY: `dc` is open, and the header describes `pixels` exactly.
        unsafe {
            let (w, h) = (GetDeviceCaps(dc, HORZRES as i32), GetDeviceCaps(dc, VERTRES as i32));
            let scale = (w as f64 / side.width as f64).min(h as f64 / side.height as f64);
            let (to_w, to_h) = ((side.width as f64 * scale) as i32, (side.height as f64 * scale) as i32);
            let info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: side.width,
                    biHeight: -side.height,
                    biPlanes: 1,
                    biBitCount: 24,
                    biCompression: BI_RGB,
                    ..Default::default()
                },
                ..Default::default()
            };
            SetStretchBltMode(dc, HALFTONE);
            let lines = StretchDIBits(
                dc, (w - to_w) / 2, (h - to_h) / 2, to_w, to_h, 0, 0, side.width, side.height,
                side.pixels.as_ptr().cast(), &info, DIB_RGB_COLORS, SRCCOPY,
            );
            check(lines != 0, "drawing a side")
        }
    }

    /// Prints into the file `to`, if given, on printers that make files.
    pub fn print(sides: &[PathBuf], job: &Job, to: Option<&str>) -> Outcome<()> {
        let Some(first) = sides.first() else { return Err(Failure("nothing to print".into())) };
        let mut next = Some(read(first)?);
        let mut lying = next.as_ref().is_some_and(|s| s.width > s.height);

        let mut settings = Settings::of(&job.printer)?;
        let mode = settings.mode();
        mode.dmFields |= DM_COLOR | DM_DUPLEX;
        mode.dmColor = if job.color { DMCOLOR_COLOR } else { DMCOLOR_MONOCHROME } as i16;
        // Turned like the pages of a book, whichever way the paper lies
        mode.dmDuplex = match (job.duplex, lying) {
            (false, _) => DMDUP_SIMPLEX,
            (true, false) => DMDUP_VERTICAL,
            (true, true) => DMDUP_HORIZONTAL,
        } as i16;
        settings.turn(lying);
        settings.settle()?;

        let title = wide(&job.title);
        let to = to.map(wide);
        // SAFETY: every string ends in a zero and outlives its use; `dc` is
        // deleted on every path.
        unsafe {
            let dc = CreateDCW(null(), settings.printer.as_ptr(), null(), settings.mode());
            check(!dc.is_null(), "reaching the printer")?;
            let document = DOCINFOW {
                cbSize: size_of::<DOCINFOW>() as i32,
                lpszDocName: title.as_ptr(),
                lpszOutput: to.as_ref().map_or(null(), |t| t.as_ptr()),
                ..Default::default()
            };
            let mut work = || -> Outcome<()> {
                check(StartDocW(dc, &document) > 0, "starting to print")?;
                for copy in 0..job.copies.max(1) {
                    if copy > 0 && job.duplex && sides.len() % 2 == 1 {
                        // Each copy starts on paper of its own
                        check(StartPage(dc) > 0 && EndPage(dc) > 0, "leaving a side blank")?;
                    }
                    for path in sides {
                        let side = match next.take() {
                            Some(side) => side,
                            None => read(path)?,
                        };
                        if (side.width > side.height) != lying {
                            lying = !lying;
                            settings.turn(lying);
                            check(!ResetDCW(dc, settings.mode()).is_null(), "turning the paper")?;
                        }
                        check(StartPage(dc) > 0, "starting a side")?;
                        draw(dc, &side)?;
                        check(EndPage(dc) > 0, "finishing a side")?;
                    }
                }
                check(EndDoc(dc) > 0, "finishing")
            };
            let done = work();
            if done.is_err() {
                AbortDoc(dc);
            }
            DeleteDC(dc);
            done
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        /// Two sides, one upright and one wide, twice, into a real PDF.
        #[test]
        fn prints_to_a_file() {
            const PDF: &str = "Microsoft Print to PDF";
            let found = printers().unwrap();
            println!("printers: {:?}", found.iter().map(|p| (&p.name, p.is_default)).collect::<Vec<_>>());
            if !found.iter().any(|p| p.name == PDF) {
                println!("not tested: {PDF} is not installed");
                return;
            }
            let dir = std::env::temp_dir().join(format!("hebrew-pdf-print-{}", std::process::id()));
            std::fs::create_dir_all(&dir).unwrap();
            let sides = [("a.jpg", &include_bytes!("../tests/upright.jpg")[..]), ("b.jpg", &include_bytes!("../tests/wide.jpg")[..])]
                .map(|(name, bytes)| {
                    let path = dir.join(name);
                    std::fs::write(&path, bytes).unwrap();
                    path
                });
            let out = dir.join("out.pdf");
            let job = Job { printer: PDF.into(), title: "בדיקה".into(), copies: 2, color: true, duplex: false };
            print(&sides, &job, Some(out.to_str().unwrap())).unwrap();
            let mut pdf = Vec::new();
            // The printer writes the file after the job was handed over
            for _ in 0..60 {
                std::thread::sleep(std::time::Duration::from_millis(500));
                pdf = std::fs::read(&out).unwrap_or_default();
                if pdf.windows(5).any(|w| w == b"%%EOF") {
                    break;
                }
            }
            let pages = pdf.windows(11).filter(|w| w == b"/Type /Page" || w == b"/Type/Page\n").count();
            println!("printed {} bytes, {pages} page marks", pdf.len());
            assert!(pdf.starts_with(b"%PDF"));
            std::fs::remove_dir_all(dir).unwrap();
        }
    }
}
