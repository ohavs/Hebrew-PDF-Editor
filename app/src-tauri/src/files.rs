//! Files going out (save, share, print) and coming in ("open with").

#[cfg(desktop)]
use std::collections::VecDeque;
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Seek, SeekFrom, Write};
#[cfg(desktop)]
use std::path::Path;
use std::path::PathBuf;
use std::sync::Mutex;

use base64::prelude::{Engine as _, BASE64_STANDARD};
use serde::Serialize;
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager, State, UriSchemeContext, UriSchemeResponder, Wry};

use crate::device::Listed;
use crate::{blocking, Failure, Outcome};

/// Files the interface may refer to, by a name it cannot make up.
#[derive(Default)]
pub struct Files {
    known: Mutex<(u32, HashMap<String, PathBuf>)>,
    /// What the app was asked to open, until the interface comes for it.
    #[cfg(desktop)]
    waiting: Mutex<VecDeque<PathBuf>>,
    /// The PDF files of the device. Unlike the others, these may be read again.
    pub listed: Mutex<Listed>,
}

impl Files {
    fn add(&self, path: impl FnOnce(&str) -> PathBuf) -> (String, PathBuf) {
        let mut known = self.known.lock().unwrap();
        known.0 += 1;
        let id = known.0.to_string();
        let path = path(&id);
        known.1.insert(id.clone(), path.clone());
        (id, path)
    }

    fn get(&self, id: &str) -> Outcome<PathBuf> {
        self.known.lock().unwrap().1.get(id).cloned().ok_or_else(|| Failure(format!("no file {id}")))
    }

    pub fn remove(&self, id: &str) -> Outcome<PathBuf> {
        self.known.lock().unwrap().1.remove(id).ok_or_else(|| Failure(format!("no file {id}")))
    }
}

fn staging_dir(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(app.path().app_cache_dir()?.join("outgoing"))
}

pub fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    // Shared and printed files are read after we let go of them, so they are
    // cleared at the next launch rather than right away. Two windows may be
    // open on a desktop, where nothing is left behind anyway.
    #[cfg(mobile)]
    let _ = fs::remove_dir_all(staging_dir(app.handle())?);
    app.manage(Files {
        #[cfg(desktop)]
        waiting: Mutex::new(std::env::args_os().nth(1).map(PathBuf::from).filter(|p| p.is_file()).into_iter().collect()),
        ..Default::default()
    });
    Ok(())
}

/// A name every file system accepts, however the document was called.
fn safe_name(name: &str) -> String {
    let clean: String = name
        .chars()
        .map(|c| if c.is_control() || r#"\/:*?"<>|"#.contains(c) { '_' } else { c })
        .collect();
    let clean = clean.trim().trim_end_matches('.');
    let (stem, ext) = split_name(clean);
    // File systems count bytes, and Hebrew takes two each
    let mut stem = stem.to_owned();
    while stem.len() + ext.len() > 200 {
        stem.pop();
    }
    if stem.is_empty() { format!("מסמך{ext}") } else { stem + ext }
}

fn split_name(name: &str) -> (&str, &str) {
    name.rfind('.').map_or((name, ""), |dot| name.split_at(dot))
}

#[tauri::command]
pub async fn stage_file(app: AppHandle, files: State<'_, Files>, name: String) -> Outcome<String> {
    // The process id keeps two open windows out of each other's files
    let dir = staging_dir(&app)?.join(std::process::id().to_string());
    let (id, path) = files.add(|id| dir.join(id).join(safe_name(&name)));
    fs::create_dir_all(path.parent().expect("built with a parent"))?;
    fs::File::create(&path)?;
    Ok(id)
}

#[tauri::command]
pub async fn stage_chunk(files: State<'_, Files>, id: String, data: String) -> Outcome<()> {
    let path = files.get(&id)?;
    blocking(move || {
        let bytes = BASE64_STANDARD.decode(data)?;
        fs::OpenOptions::new().append(true).open(path)?.write_all(&bytes)?;
        Ok(())
    })
    .await
}

#[cfg(desktop)]
#[tauri::command]
pub async fn save_to_downloads(app: AppHandle, files: State<'_, Files>, id: String) -> Outcome<String> {
    let staged = files.remove(&id)?;
    let downloads = app.path().download_dir()?;
    blocking(move || {
        fs::create_dir_all(&downloads)?;
        let saved = copy_to_free_name(&staged, &downloads)?;
        let _ = fs::remove_dir_all(staged.parent().expect("built with a parent"));
        Ok(saved)
    })
    .await
}

/// Never overwrites: "a.pdf", then "a (1).pdf", as browsers do.
#[cfg(desktop)]
fn copy_to_free_name(from: &Path, dir: &Path) -> Outcome<String> {
    let name = from.file_name().unwrap_or_default().to_string_lossy();
    let (stem, ext) = split_name(&name);
    for n in 0.. {
        let candidate = if n == 0 { name.to_string() } else { format!("{stem} ({n}){ext}") };
        let target = dir.join(&candidate);
        let mut out = match fs::OpenOptions::new().write(true).create_new(true).open(&target) {
            Ok(out) => out,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.into()),
        };
        let copied = fs::File::open(from).and_then(|mut f| std::io::copy(&mut f, &mut out)).and_then(|_| out.sync_all());
        if let Err(e) = copied {
            drop(out);
            let _ = fs::remove_file(&target);
            return Err(e.into());
        }
        return Ok(candidate);
    }
    unreachable!("some number is free")
}

#[derive(Serialize)]
pub struct Opened {
    id: String,
    name: String,
}

#[cfg(desktop)]
#[tauri::command]
pub fn take_opened_file(files: State<'_, Files>) -> Option<Opened> {
    let path = files.waiting.lock().unwrap().pop_front()?;
    let name = path.file_name()?.to_string_lossy().into_owned();
    Some(Opened { id: files.add(|_| path).0, name })
}

/// Another file was double clicked while the app is open: it opens in this same
/// window. Started without a file, the app only comes to the front.
#[cfg(windows)]
pub fn open_another(app: &AppHandle, args: Vec<String>, folder: String) {
    use tauri::Emitter;
    if let Some(path) = args.get(1).map(|arg| Path::new(&folder).join(arg)).filter(|p| p.is_file()) {
        app.state::<Files>().waiting.lock().unwrap().push_back(path);
        let _ = app.emit("file-waiting", ());
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// `<id>` → the whole file, `<id>/<from>/<to>` → a part of it.
fn read_asked(files: &Files, asked: &str) -> Outcome<Vec<u8>> {
    let mut asked = asked.trim_matches('/').split('/');
    let id = asked.next().unwrap_or_default();
    let listed = files.listed.lock().unwrap().get(id);
    let path = listed.unwrap_or_else(|| files.remove(id))?;
    let (Some(from), Some(to)) = (asked.next(), asked.next()) else { return Ok(fs::read(path)?) };
    let (from, to): (u64, u64) = (from.parse()?, to.parse()?);
    let mut file = fs::File::open(path)?;
    file.seek(SeekFrom::Start(from))?;
    let mut bytes = Vec::new();
    file.take(to.saturating_sub(from)).read_to_end(&mut bytes)?;
    Ok(bytes)
}

/// `opened://localhost/<id>` → the file's bytes. Once, unless it is one of the device's.
pub fn serve_opened(ctx: UriSchemeContext<'_, Wry>, request: Request<Vec<u8>>, responder: UriSchemeResponder) {
    let app = ctx.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (status, body) = match read_asked(&app.state::<Files>(), request.uri().path()) {
            Ok(bytes) => (StatusCode::OK, bytes),
            Err(e) => (StatusCode::NOT_FOUND, e.0.into_bytes()),
        };
        responder.respond(
            Response::builder()
                .status(status)
                .header(header::CONTENT_TYPE, "application/octet-stream")
                .header(header::CACHE_CONTROL, "no-store")
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .body(body)
                .expect("static headers are valid"),
        );
    });
}

// The interface only calls these on Android
#[cfg(desktop)]
mod android_only {
    use super::*;

    #[tauri::command]
    pub fn share_file(id: String) -> Outcome<()> {
        Err(Failure(format!("cannot share {id} here")))
    }
    #[tauri::command]
    pub fn print_file(id: String, color: bool, duplex: bool, landscape: bool) -> Outcome<()> {
        Err(Failure(format!("cannot print {id} here ({color}, {duplex}, {landscape})")))
    }
    #[tauri::command]
    pub fn set_system_bars() {}
    #[tauri::command]
    pub fn haptic() {}
    #[tauri::command]
    pub fn catch_back() {}
}

#[cfg(target_os = "android")]
mod android_only {
    use super::*;
    use crate::Android;
    use serde::Deserialize;
    use serde_json::{json, Value};

    #[tauri::command]
    pub async fn save_to_downloads(files: State<'_, Files>, android: State<'_, Android>, id: String) -> Outcome<String> {
        #[derive(Deserialize)]
        struct Saved {
            name: String,
        }
        let staged = files.remove(&id)?;
        let saved: Saved = android.0.run_mobile_plugin_async("saveToDownloads", json!({ "path": staged })).await?;
        let _ = fs::remove_dir_all(staged.parent().expect("built with a parent"));
        Ok(saved.name)
    }

    #[tauri::command]
    pub async fn share_file(files: State<'_, Files>, android: State<'_, Android>, id: String) -> Outcome<()> {
        let path = files.remove(&id)?;
        android.0.run_mobile_plugin_async::<Value>("share", json!({ "path": path })).await?;
        Ok(())
    }

    #[tauri::command]
    pub async fn print_file(
        files: State<'_, Files>,
        android: State<'_, Android>,
        id: String,
        color: bool,
        duplex: bool,
        landscape: bool,
    ) -> Outcome<()> {
        let path = files.remove(&id)?;
        android.0.run_mobile_plugin_async::<Value>("print", json!({ "path": path, "color": color, "duplex": duplex, "landscape": landscape })).await?;
        Ok(())
    }

    #[tauri::command]
    pub async fn take_opened_file(files: State<'_, Files>, android: State<'_, Android>) -> Outcome<Option<Opened>> {
        #[derive(Deserialize)]
        struct Waiting {
            path: Option<PathBuf>,
            name: Option<String>,
        }
        let waiting: Waiting = android.0.run_mobile_plugin_async("takeOpened", json!({})).await?;
        Ok(waiting.path.map(|path| Opened {
            id: files.add(|_| path).0,
            name: waiting.name.unwrap_or_else(|| "מסמך.pdf".into()),
        }))
    }

    #[tauri::command]
    pub async fn set_system_bars(android: State<'_, Android>, color: String, dark: bool) -> Outcome<()> {
        android.0.run_mobile_plugin_async::<Value>("setSystemBars", json!({ "color": color, "dark": dark })).await?;
        Ok(())
    }

    #[tauri::command]
    pub async fn catch_back(android: State<'_, Android>, on: bool) -> Outcome<()> {
        android.0.run_mobile_plugin_async::<Value>("catchBack", json!({ "on": on })).await?;
        Ok(())
    }

    #[tauri::command]
    pub async fn haptic(android: State<'_, Android>) -> Outcome<()> {
        android.0.run_mobile_plugin_async::<Value>("haptic", json!({})).await?;
        Ok(())
    }
}
pub use android_only::*;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_safe_on_every_system() {
        assert_eq!(safe_name("חוזה 1/2: סופי?.pdf"), "חוזה 1_2_ סופי_.pdf");
        assert_eq!(safe_name("../../x.pdf"), ".._.._x.pdf");
        assert_eq!(safe_name(".pdf"), "מסמך.pdf");
        let long = safe_name(&format!("{}.pdf", "א".repeat(300)));
        assert!(long.len() <= 200 && long.ends_with("א.pdf"));
    }

    #[test]
    fn a_file_is_read_whole_once_or_in_parts() {
        let path = std::env::temp_dir().join(format!("hebrew-pdf-parts-{}.pdf", std::process::id()));
        fs::write(&path, "0123456789").unwrap();
        let files = Files::default();
        let (id, _) = files.add(|_| path.clone());
        assert_eq!(read_asked(&files, &format!("/{id}/2/5")).unwrap(), b"234");
        assert!(read_asked(&files, &format!("/{id}")).is_err());
        let (id, _) = files.add(|_| path.clone());
        assert_eq!(read_asked(&files, &format!("/{id}")).unwrap(), b"0123456789");
        assert!(read_asked(&files, "/d0").is_err());
        assert!(read_asked(&files, "/../../etc/passwd").is_err());
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn saving_never_overwrites() {
        let dir = std::env::temp_dir().join(format!("hebrew-pdf-test-{}", std::process::id()));
        let downloads = dir.join("downloads");
        fs::create_dir_all(&downloads).unwrap();
        let staged = dir.join("א.pdf");
        fs::write(&staged, "one").unwrap();
        assert_eq!(copy_to_free_name(&staged, &downloads).unwrap(), "א.pdf");
        fs::write(&staged, "two").unwrap();
        assert_eq!(copy_to_free_name(&staged, &downloads).unwrap(), "א (1).pdf");
        assert_eq!(fs::read_to_string(downloads.join("א.pdf")).unwrap(), "one");
        assert_eq!(fs::read_to_string(downloads.join("א (1).pdf")).unwrap(), "two");
        fs::remove_dir_all(dir).unwrap();
    }
}
