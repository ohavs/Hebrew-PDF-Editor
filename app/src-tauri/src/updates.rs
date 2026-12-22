//! In-app updates, the same on Windows and Android: read `latest.json` from the
//! newest GitHub release, download, check the signature, start the installer.
//! The file has the format of Tauri's own updater, which does not cover Android.

use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::Path;
use std::time::Duration;

use base64::prelude::{Engine as _, BASE64_STANDARD};
use minisign_verify::{PublicKey, Signature};
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

use crate::{blocking, Failure, Outcome};

const LATEST: &str = "https://github.com/ohavs/Hebrew-PDF-Editor/releases/latest/download/latest.json";
const PUBLIC_KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEZBQjVBQzRGQzRBRUNBNUIKUldSYnlxN0VUNnkxK29qa0xxNy95MFVZMEFTUzRibWM1SzVaN1IvZitoMXlTdElyV0dTNHVLbi8K";
const PLATFORM: &str = if cfg!(target_os = "android") { "android-aarch64" } else { "windows-x86_64" };

#[derive(Deserialize)]
struct Latest {
    version: String,
    #[serde(default)]
    notes: String,
    platforms: HashMap<String, Asset>,
}

#[derive(Deserialize)]
struct Asset {
    url: String,
    signature: String,
}

#[derive(Serialize)]
pub struct UpdateInfo {
    version: String,
    notes: String,
}

fn numbers(version: &str) -> Option<[u64; 3]> {
    let parts: Vec<u64> = version.trim_start_matches('v').split('.').map(|p| p.parse().ok()).collect::<Option<_>>()?;
    parts.try_into().ok()
}

fn is_newer(candidate: &str, current: &str) -> bool {
    matches!((numbers(candidate), numbers(current)), (Some(a), Some(b)) if a > b)
}

/// Read directly rather than by running `getprop`: the copy of a running app
/// that starts another program can hang, and the update check with it.
#[cfg(target_os = "android")]
fn system_property(name: &std::ffi::CStr) -> Option<String> {
    let mut value = [0u8; libc::PROP_VALUE_MAX as usize];
    // SAFETY: the name ends with a zero, and the system writes at most
    // PROP_VALUE_MAX bytes, the closing zero included.
    let length = unsafe { libc::__system_property_get(name.as_ptr(), value.as_mut_ptr().cast()) };
    let length = usize::try_from(length).ok()?;
    Some(String::from_utf8_lossy(value.get(..length)?).trim().to_owned())
}

/// CI tests an update before it is public by pointing the app elsewhere. That
/// is safe to leave in: nothing without our signature gets installed.
fn latest_url() -> String {
    #[cfg(target_os = "android")]
    let other = system_property(c"debug.hebrewpdf.updates");
    #[cfg(not(target_os = "android"))]
    let other = std::env::var("HEBREW_PDF_UPDATES").ok();
    other.filter(|url| !url.is_empty()).unwrap_or_else(|| LATEST.into())
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_recv_response(Some(Duration::from_secs(30)))
        .build()
        .into()
}

fn newer_release(url: &str, current: &str) -> Outcome<Option<(Latest, Asset)>> {
    let text = agent().get(url).call()?.body_mut().read_to_string()?;
    let mut latest: Latest = serde_json::from_str(&text)?;
    if !is_newer(&latest.version, current) {
        return Ok(None);
    }
    Ok(latest.platforms.remove(PLATFORM).map(|asset| (latest, asset)))
}

fn verify(bytes: &[u8], signature: &str, key: &str) -> Outcome<()> {
    let text = |encoded: &str| -> Outcome<String> { Ok(String::from_utf8(BASE64_STANDARD.decode(encoded.trim())?)?) };
    let key = PublicKey::decode(&text(key)?)?;
    key.verify(bytes, &Signature::decode(&text(signature)?)?, true)?;
    Ok(())
}

/// Leaves the installer at `target` only if it is really ours.
fn download(asset: &Asset, target: &Path, key: &str, progress: impl Fn(f64)) -> Outcome<()> {
    // Android may stop the app to grant it permission to install. Do not
    // download again when the user comes back.
    if fs::read(target).is_ok_and(|bytes| verify(&bytes, &asset.signature, key).is_ok()) {
        return Ok(());
    }
    let mut response = agent().get(&asset.url).call()?;
    let total = response.body().content_length();
    let mut reader = response.body_mut().as_reader();
    let mut bytes = Vec::new();
    let mut chunk = vec![0; 256 * 1024];
    let mut reported = 0;
    loop {
        let n = reader.read(&mut chunk)?;
        if n == 0 {
            break;
        }
        bytes.extend_from_slice(&chunk[..n]);
        if let Some(total) = total.filter(|t| *t > 0) {
            let percent = bytes.len() as u64 * 100 / total;
            if percent > reported {
                reported = percent;
                progress(percent as f64 / 100.0);
            }
        }
    }
    verify(&bytes, &asset.signature, key)?;
    fs::create_dir_all(target.parent().expect("the updates folder"))?;
    fs::write(target, bytes)?;
    Ok(())
}

fn current_version(app: &AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Outcome<Option<UpdateInfo>> {
    let current = current_version(&app);
    blocking(move || {
        let found = newer_release(&latest_url(), &current)?;
        Ok(found.map(|(latest, _)| UpdateInfo { version: latest.version, notes: latest.notes }))
    })
    .await
}

#[tauri::command]
pub async fn install_update(app: AppHandle, progress: Channel<f64>) -> Outcome<()> {
    let current = current_version(&app);
    let file = if cfg!(target_os = "android") { "update.apk" } else { "update-setup.exe" };
    let target = app.path().app_cache_dir()?.join("updates").join(file);
    let installer = target.clone();
    blocking(move || {
        let (_, asset) =
            newer_release(&latest_url(), &current)?.ok_or_else(|| Failure("no newer release".into()))?;
        download(&asset, &target, PUBLIC_KEY, |done| {
            let _ = progress.send(done);
        })
    })
    .await?;
    install(&app, &installer).await
}

/// Android asks the user itself, and replaces the app when they agree.
#[cfg(target_os = "android")]
async fn install(app: &AppHandle, apk: &Path) -> Outcome<()> {
    let android = app.state::<crate::Android>();
    android.0.run_mobile_plugin_async::<serde_json::Value>("install", serde_json::json!({ "path": apk })).await?;
    Ok(())
}

/// The installer shows its progress, replaces the app and opens it again.
#[cfg(desktop)]
async fn install(app: &AppHandle, setup: &Path) -> Outcome<()> {
    std::process::Command::new(setup).args(["/P", "/UPDATE", "/R"]).spawn()?;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_compare_as_numbers() {
        assert!(is_newer("0.10.0", "0.9.9"));
        assert!(is_newer("v1.0.0", "0.9.9"));
        assert!(!is_newer("0.2.0", "0.2.0"));
        assert!(!is_newer("0.1.9", "0.2.0"));
        assert!(!is_newer("latest", "0.2.0"));
    }

    // "hello", signed with `tauri signer` and a key made for this test
    const TEST_KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDE0QTMyOUFDMzFFOERDRjAKUldUdzNPZ3hyQ21qRkFubW1KTFlKTlpsNHVyS0VMU1puTE5IOE1TQ3d3NUk0YUJKbzdUbHFTSEoK";
    const SIGNATURE: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVUdzNPZ3hyQ21qRkpTRkJTZ2pDaGQ0bWxabUNkRFR2N3VjM3NkdXNPQWRaZmhpSE9GS3lFZEovOEMwRWp1UGNzcFZSNTBNU0tUaklmZXlKUDFrRzlWL28zWkk1cGFvSHc0PQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3OTIwOTY0CWZpbGU6Zi5iaW4KMTdzMVRZTHVISUFUekdBNnR4QUNWMXBsYUJKYkhLcTI0TmNrNXZOZEZNWmRLYlY2eUNaYkNsSHlKMG5YeWYrTVpFQjQvdlV4dklJNm14VGRtczNwQkE9PQo=";

    #[test]
    fn only_a_signed_file_is_kept() {
        use std::io::{BufRead, BufReader, Write};
        use std::net::TcpListener;

        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", server.local_addr().unwrap());
        let latest = format!(
            r#"{{"version":"0.3.0","notes":"x","platforms":{{"{PLATFORM}":{{"url":"{base}/good","signature":"{SIGNATURE}"}}}}}}"#
        );
        std::thread::spawn(move || {
            for stream in server.incoming() {
                let mut stream = stream.unwrap();
                let request = BufReader::new(&stream).lines().map_while(Result::ok).take_while(|l| !l.is_empty());
                let path = request.collect::<Vec<_>>()[0].split(' ').nth(1).unwrap().to_owned();
                let body = match path.as_str() {
                    "/latest.json" => latest.as_str(),
                    "/good" => "hello",
                    _ => "hullo",
                };
                write!(stream, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
            }
        });

        let manifest = format!("{base}/latest.json");
        assert!(newer_release(&manifest, "0.3.0").unwrap().is_none());
        let (latest, good) = newer_release(&manifest, "0.2.0").unwrap().unwrap();
        assert_eq!(latest.version, "0.3.0");

        let dir = std::env::temp_dir().join(format!("hebrew-pdf-updates-{}", std::process::id()));
        let target = dir.join("setup.exe");
        let tampered = Asset { url: format!("{base}/bad"), signature: good.signature.clone() };
        assert!(download(&tampered, &target, TEST_KEY, |_| ()).is_err());
        assert!(!target.exists());
        assert!(download(&good, &target, PUBLIC_KEY, |_| ()).is_err());
        assert!(!target.exists());
        download(&good, &target, TEST_KEY, |_| ()).unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"hello");
        // Already there and valid: not fetched again
        download(&tampered, &target, TEST_KEY, |_| ()).unwrap();
        fs::remove_dir_all(dir).unwrap();
    }
}
