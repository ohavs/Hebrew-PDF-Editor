//! Every PDF on the device, wherever it is: found, listed, and read in place.

#[cfg(desktop)]
use std::fs;
use std::collections::HashMap;
use std::fs::Metadata;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

use crate::files::Files;
use crate::{blocking, Failure, Outcome};

#[derive(Serialize, Debug, Clone)]
pub struct Found {
    id: String,
    name: String,
    /// Where it is, from the person's own folder or the drive down, with "/" between
    folder: String,
    size: u64,
    /// Milliseconds since 1970
    modified: u64,
    /// Kept in the cloud only: reading it would download it
    away: bool,
}

/// The files that were listed. The interface may read these, and no others.
#[derive(Default)]
pub struct Listed {
    ids: HashMap<PathBuf, usize>,
    paths: Vec<PathBuf>,
}

impl Listed {
    /// A file keeps its id for as long as the app runs.
    fn id(&mut self, path: PathBuf) -> String {
        let n = *self.ids.entry(path).or_insert_with_key(|path| {
            self.paths.push(path.clone());
            self.paths.len() - 1
        });
        format!("d{n}")
    }

    /// None for an id that is not of a listed file at all.
    pub fn get(&self, id: &str) -> Option<Outcome<PathBuf>> {
        let n = id.strip_prefix('d')?;
        Some(n.parse().ok().and_then(|n: usize| self.paths.get(n)).cloned().ok_or_else(|| Failure(format!("no file {id}"))))
    }
}

fn is_pdf(name: &str) -> bool {
    // One that starts with a dot is hidden, or on its way to be deleted
    !name.starts_with('.') && name.len() > 4 && name.as_bytes()[name.len() - 4..].eq_ignore_ascii_case(b".pdf")
}

#[cfg(windows)]
fn is_away(meta: &Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const OFFLINE: u32 = 0x1000;
    const RECALL_ON_OPEN: u32 = 0x4_0000;
    const RECALL_ON_DATA_ACCESS: u32 = 0x40_0000;
    meta.file_attributes() & (OFFLINE | RECALL_ON_OPEN | RECALL_ON_DATA_ACCESS) != 0
}
#[cfg(not(windows))]
fn is_away(_: &Metadata) -> bool {
    false
}

/// `root` is taken off the folder's name, and `called` put in its place.
fn describe(listed: &mut Listed, path: PathBuf, meta: &Metadata, root: &Path, called: &str) -> Option<Found> {
    let name = path.file_name()?.to_str()?.to_owned();
    if !is_pdf(&name) || !meta.is_file() || meta.len() == 0 {
        return None;
    }
    let inside = path.parent()?.strip_prefix(root).ok()?;
    let folder: Vec<&str> = Some(called).filter(|c| !c.is_empty()).into_iter().chain(inside.iter().filter_map(|part| part.to_str())).collect();
    Some(Found {
        name,
        folder: folder.join("/"),
        size: meta.len(),
        modified: meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64),
        away: is_away(meta),
        id: listed.id(path),
    })
}

#[cfg(desktop)]
mod walk {
    use super::*;

    /// Programs and the system keep files of their own there, and nobody looks for them.
    fn is_theirs(name: &str, meta: &Metadata) -> bool {
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            const HIDDEN: u32 = 0x2;
            const SYSTEM: u32 = 0x4;
            if meta.file_attributes() & (HIDDEN | SYSTEM) != 0 {
                return true;
            }
        }
        let _ = meta;
        name.starts_with(['.', '$'])
            || ["node_modules", "windows", "program files", "program files (x86)", "programdata", "appdata"]
                .contains(&name.to_lowercase().as_str())
    }

    /// Every PDF under `root`. A folder that cannot be read is passed over, and
    /// links are not followed: they may lead round in circles.
    pub fn pdfs(root: &Path, skip: &[PathBuf]) -> Vec<(PathBuf, Metadata)> {
        let mut found = Vec::new();
        let mut folders = vec![root.to_owned()];
        while let Some(folder) = folders.pop() {
            for entry in fs::read_dir(&folder).into_iter().flatten().flatten() {
                let (Ok(kind), Ok(name)) = (entry.file_type(), entry.file_name().into_string()) else { continue };
                if kind.is_symlink() || !(kind.is_dir() || is_pdf(&name)) {
                    continue;
                }
                // On Windows this comes with the listing itself, and costs nothing more
                let Ok(meta) = entry.metadata() else { continue };
                let path = entry.path();
                if meta.is_file() {
                    found.push((path, meta));
                } else if !is_theirs(&name, &meta) && !skip.contains(&path) {
                    folders.push(path);
                }
            }
        }
        found
    }

    /// Where to look, and what to call it. The person's own folder first, then the other drives.
    pub fn places(home: PathBuf) -> Vec<(PathBuf, String)> {
        #[cfg_attr(not(windows), allow(unused_mut))]
        let mut places = vec![(home, String::new())];
        #[cfg(windows)]
        {
            use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives};
            const FIXED: u32 = 3;
            // SAFETY: takes nothing.
            let drives = unsafe { GetLogicalDrives() };
            for letter in (0..26u8).filter(|n| drives & (1 << n) != 0).map(|n| (b'A' + n) as char) {
                let root = format!("{letter}:\\");
                // SAFETY: the string ends in a zero.
                if unsafe { GetDriveTypeW(crate::print::wide(&root).as_ptr()) } == FIXED {
                    places.push((PathBuf::from(root), format!("{letter}:")));
                }
            }
        }
        places
    }
}

/// Tells of the files one place after another, as each is done. False if
/// the person has not allowed the app to see them.
#[cfg(desktop)]
#[tauri::command]
pub async fn list_device_files(app: AppHandle, found: Channel<Vec<Found>>) -> Outcome<bool> {
    let home = app.path().home_dir()?;
    blocking(move || {
        // Other people's folders on this computer are not ours to list
        let skip: Vec<PathBuf> = home.parent().map(Path::to_owned).into_iter().collect();
        for (root, called) in walk::places(home) {
            let files = walk::pdfs(&root, if called.is_empty() { &[] } else { &skip });
            let state = app.state::<Files>();
            let mut listed = state.listed.lock().unwrap();
            let files = files.into_iter().filter_map(|(path, meta)| describe(&mut listed, path, &meta, &root, &called)).collect();
            drop(listed);
            found.send(files)?;
        }
        Ok(true)
    })
    .await
}

#[cfg(desktop)]
#[tauri::command]
pub fn allow_device_files() {}

#[cfg(target_os = "android")]
mod android {
    use super::*;
    use crate::Android;
    use serde::Deserialize;
    use serde_json::{json, Value};
    use tauri::State;

    #[derive(Deserialize)]
    struct Seen {
        allowed: bool,
        #[serde(default)]
        paths: Vec<PathBuf>,
        /// The phone's own storage; memory cards are beside it
        root: PathBuf,
    }

    /// Android keeps a list of all files, so there is no need to go over the folders.
    #[tauri::command]
    pub async fn list_device_files(app: AppHandle, android: State<'_, Android>, found: Channel<Vec<Found>>) -> Outcome<bool> {
        let Seen { allowed, paths, root } = android.0.run_mobile_plugin_async("devicePdfs", json!({})).await?;
        if !allowed {
            return Ok(false);
        }
        blocking(move || {
            let mut seen = Vec::with_capacity(paths.len());
            for path in paths {
                // The list may still have files that are gone
                if let Ok(meta) = path.metadata() {
                    seen.push((path, meta));
                }
            }
            let state = app.state::<Files>();
            let mut listed = state.listed.lock().unwrap();
            let files = seen
                .into_iter()
                .filter_map(|(path, meta)| {
                    if path.starts_with(&root) {
                        return describe(&mut listed, path, &meta, &root, "");
                    }
                    // /storage/1234-5678/…
                    let card: PathBuf = path.iter().take(3).collect();
                    describe(&mut listed, path, &meta, &card, "SD")
                })
                .collect();
            drop(listed);
            found.send(files)?;
            Ok(true)
        })
        .await
    }

    #[tauri::command]
    pub async fn allow_device_files(android: State<'_, Android>) -> Outcome<()> {
        android.0.run_mobile_plugin_async::<Value>("askForDevicePdfs", json!({})).await?;
        Ok(())
    }
}
#[cfg(target_os = "android")]
pub use android::*;

#[cfg(all(test, desktop))]
mod tests {
    use super::*;

    #[test]
    fn finds_what_people_keep_and_not_what_programs_do() {
        let root = std::env::temp_dir().join(format!("hebrew-pdf-device-{}", std::process::id()));
        for path in ["חוזה.pdf", "Downloads/חשבונות/ינואר.PDF", "Downloads/a.txt", "Downloads/.b.pdf", ".cache/c.pdf", "x/node_modules/d.pdf", "x/pdf", "other/e.pdf"] {
            let path = root.join(path);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, "%PDF").unwrap();
        }
        fs::write(root.join("ריק.pdf"), "").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&root, root.join("x/round")).unwrap();

        let mut listed = Listed::default();
        let mut list = |called: &str| {
            let mut found: Vec<Found> =
                walk::pdfs(&root, &[root.join("other")]).into_iter().filter_map(|(p, m)| describe(&mut listed, p, &m, &root, called)).collect();
            found.sort_by(|a, b| a.name.cmp(&b.name));
            found
        };
        let found = list("");
        assert_eq!(found.iter().map(|f| (f.folder.as_str(), f.name.as_str())).collect::<Vec<_>>(), [("", "חוזה.pdf"), ("Downloads/חשבונות", "ינואר.PDF")]);
        assert!(found.iter().all(|f| f.size == 4 && f.modified > 1_600_000_000_000 && !f.away));
        // The same files again have the same ids
        let again = list("D:");
        assert_eq!(again[1].folder, "D:/Downloads/חשבונות");
        assert_eq!(again.iter().map(|f| &f.id).collect::<Vec<_>>(), found.iter().map(|f| &f.id).collect::<Vec<_>>());

        assert_eq!(listed.get(&found[0].id).unwrap().unwrap(), root.join("חוזה.pdf"));
        assert!(listed.get("d99").unwrap().is_err());
        assert!(listed.get("1").is_none());
        fs::remove_dir_all(root).unwrap();
    }
}
