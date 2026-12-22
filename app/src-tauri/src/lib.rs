//! The thin layer between the UI and the engine: commands, files, page images.

use std::io::Write;
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::Instant;

use engine::{DocId, Engine, InkStyle, PageSize, SearchHit, TextBox};
use serde::{Serialize, Serializer};
use tauri::http::{header, Response, StatusCode};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

static STARTED: OnceLock<Instant> = OnceLock::new();

/// Codes the UI turns into Hebrew; `detail` is for bug reports.
#[derive(Debug)]
struct Failure {
    code: &'static str,
    detail: String,
}

impl Serialize for Failure {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut out = s.serialize_struct("Failure", 2)?;
        out.serialize_field("code", self.code)?;
        out.serialize_field("detail", &self.detail)?;
        out.end()
    }
}

impl From<engine::Error> for Failure {
    fn from(e: engine::Error) -> Self {
        let code = match e {
            engine::Error::Password => "password",
            engine::Error::BadFile => "badFile",
            engine::Error::Empty => "empty",
            _ => "engine",
        };
        Self { code, detail: e.to_string() }
    }
}

impl From<std::io::Error> for Failure {
    fn from(e: std::io::Error) -> Self {
        Self { code: "file", detail: e.to_string() }
    }
}

/// Engine calls block, so they stay off the threads that keep the UI alive.
async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, Failure> + Send + 'static,
) -> Result<T, Failure> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| Failure { code: "engine", detail: e.to_string() })?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Opened {
    id: DocId,
    name: String,
    pages: Vec<PageSize>,
}

fn opened(engine: &Engine, id: DocId, name: String) -> Result<Opened, Failure> {
    Ok(Opened { id, name, pages: engine.pages(id)? })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Startup {
    /// From the start of our code to the UI asking for this.
    ready_ms: u64,
    platform: &'static str,
    /// A file the app was launched with, for "open with".
    file: Option<String>,
}

#[tauri::command]
fn startup() -> Startup {
    Startup {
        ready_ms: STARTED.get().map_or(0, |t| t.elapsed().as_millis() as u64),
        platform: std::env::consts::OS,
        file: std::env::args().nth(1).filter(|a| std::path::Path::new(a).is_file()),
    }
}

#[tauri::command]
async fn open_document(
    app: AppHandle, engine: State<'_, Engine>, path: FilePath, password: Option<String>,
) -> Result<Opened, Failure> {
    let engine = engine.inner().clone();
    blocking(move || {
        let name = display_name(&path);
        let bytes = app.fs().read(path)?;
        let id = engine.open(bytes, password)?;
        opened(&engine, id, name)
    })
    .await
}

fn display_name(path: &FilePath) -> String {
    let name = match path {
        FilePath::Path(p) => p.file_name().map(|n| n.to_string_lossy().into_owned()),
        // Android hands out opaque content:// links; some end in a file name.
        FilePath::Url(u) => u
            .path_segments()
            .and_then(|mut s| s.next_back())
            .map(percent_decode)
            .map(|s| s.rsplit(['/', ':']).next().unwrap_or_default().to_owned()),
    };
    name.filter(|n| n.to_lowercase().ends_with(".pdf")).unwrap_or_else(|| "מסמך.pdf".into())
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = bytes.get(i + 1..i + 3).and_then(|h| std::str::from_utf8(h).ok());
        match (bytes[i], hex.and_then(|h| u8::from_str_radix(h, 16).ok())) {
            (b'%', Some(byte)) => {
                out.push(byte);
                i += 3;
            }
            (byte, _) => {
                out.push(byte);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[tauri::command]
async fn new_document(engine: State<'_, Engine>) -> Result<Opened, Failure> {
    let engine = engine.inner().clone();
    blocking(move || opened(&engine, engine.create()?, "מסמך חדש.pdf".into())).await
}

#[tauri::command]
async fn sample_document(engine: State<'_, Engine>, pages: u32) -> Result<Opened, Failure> {
    let engine = engine.inner().clone();
    blocking(move || opened(&engine, engine.sample(pages.clamp(1, 2000))?, "מסמך בדיקה.pdf".into())).await
}

#[tauri::command]
async fn close_document(engine: State<'_, Engine>, id: DocId) -> Result<(), Failure> {
    let engine = engine.inner().clone();
    blocking(move || Ok(engine.close(id)?)).await
}

#[tauri::command]
async fn add_text(engine: State<'_, Engine>, id: DocId, page: u32, text: TextBox) -> Result<Vec<char>, Failure> {
    let engine = engine.inner().clone();
    blocking(move || Ok(engine.add_text(id, page, text)?)).await
}

#[tauri::command]
async fn add_ink(
    engine: State<'_, Engine>, id: DocId, page: u32, points: Vec<[f32; 2]>, style: InkStyle,
) -> Result<(), Failure> {
    let engine = engine.inner().clone();
    blocking(move || Ok(engine.add_ink(id, page, points, style)?)).await
}

#[tauri::command]
async fn search(engine: State<'_, Engine>, id: DocId, query: String) -> Result<Vec<SearchHit>, Failure> {
    let engine = engine.inner().clone();
    blocking(move || Ok(engine.search(id, &query, 2000)?)).await
}

#[tauri::command]
async fn save_document(app: AppHandle, engine: State<'_, Engine>, id: DocId, path: FilePath) -> Result<(), Failure> {
    let engine = engine.inner().clone();
    blocking(move || {
        let bytes = engine.save(id)?;
        match path {
            // Write beside the target and swap, so a failure never leaves half a file.
            FilePath::Path(path) => {
                let mut partial = path.clone().into_os_string();
                partial.push(".partial");
                let partial = PathBuf::from(partial);
                let written = std::fs::File::create(&partial)
                    .and_then(|mut f| f.write_all(&bytes).and_then(|()| f.sync_all()))
                    .and_then(|()| std::fs::rename(&partial, &path));
                if written.is_err() {
                    let _ = std::fs::remove_file(&partial);
                }
                written?;
            }
            url => {
                let mut options = OpenOptions::new();
                options.write(true).truncate(true).create(true);
                let mut file = app.fs().open(url, options)?;
                file.write_all(&bytes)?;
                file.flush()?;
            }
        }
        Ok(())
    })
    .await
}

/// `page://localhost/<document>/<page>/<width>` → a bitmap.
fn page_image(engine: &Engine, path: &str) -> Response<Vec<u8>> {
    let reply = |status: StatusCode, body: Vec<u8>| {
        Response::builder()
            .status(status)
            .header(header::CONTENT_TYPE, "image/bmp")
            .header(header::CACHE_CONTROL, "no-store")
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(body)
            .expect("static headers are valid")
    };
    let mut parts = path.trim_matches('/').split('/').map(str::parse::<u32>);
    let (Some(Ok(doc)), Some(Ok(page)), Some(Ok(width))) = (parts.next(), parts.next(), parts.next()) else {
        return reply(StatusCode::BAD_REQUEST, Vec::new());
    };
    match engine.render(doc, page, width) {
        Ok(image) => reply(StatusCode::OK, image.bmp),
        Err(engine::Error::Superseded) => reply(StatusCode::SERVICE_UNAVAILABLE, Vec::new()),
        Err(_) => reply(StatusCode::NOT_FOUND, Vec::new()),
    }
}

fn library_dirs(app: &tauri::App) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = app.path().resource_dir().into_iter().collect();
    if cfg!(debug_assertions) {
        let target = if cfg!(windows) { "windows-x64" } else { "linux-x64" };
        dirs.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../vendor/pdfium").join(target));
    }
    dirs
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    STARTED.get_or_init(Instant::now);
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .register_asynchronous_uri_scheme_protocol("page", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                let engine = app.state::<Engine>();
                responder.respond(page_image(&engine, request.uri().path()));
            });
        })
        .setup(|app| {
            let engine = Engine::start(library_dirs(app))?;
            app.manage(engine);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            startup,
            open_document,
            new_document,
            sample_document,
            close_document,
            add_text,
            add_ink,
            search,
            save_document
        ])
        .run(tauri::generate_context!())
        .expect("the app could not start");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_come_from_paths_and_content_links() {
        let url = |s: &str| display_name(&FilePath::Url(s.parse().unwrap()));
        assert_eq!(display_name(&FilePath::Path("/a/חוזה.pdf".into())), "חוזה.pdf");
        assert_eq!(url("content://x/document/primary%3ADownload%2F%D7%90.pdf"), "א.pdf");
        assert_eq!(url("content://x/document/msf%3A1234"), "מסמך.pdf");
    }
}
