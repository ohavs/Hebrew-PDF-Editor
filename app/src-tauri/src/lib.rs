//! The native side of the app. The interface, and for now all PDF work, is the
//! website's own code in the web view; this gives it files, sharing, printing
//! and updates.

mod alive;
mod default_app;
mod files;
mod print;
mod updates;

use serde::{Serialize, Serializer};

/// The interface shows its own Hebrew message; this text is for bug reports.
#[derive(Debug)]
pub struct Failure(String);

impl<E: std::error::Error> From<E> for Failure {
    fn from(e: E) -> Self {
        Self(e.to_string())
    }
}

impl Serialize for Failure {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.0)
    }
}

type Outcome<T> = Result<T, Failure>;

/// File and network work stays off the threads that keep the interface alive.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Outcome<T> + Send + 'static) -> Outcome<T> {
    tauri::async_runtime::spawn_blocking(f).await?
}

/// The Kotlin half: `android/HostPlugin.kt`.
#[cfg(target_os = "android")]
struct Android(tauri::plugin::PluginHandle<tauri::Wry>);

#[cfg(target_os = "android")]
fn android_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    use tauri::Manager;
    tauri::plugin::Builder::new("host")
        .setup(|app, api| {
            app.manage(Android(api.register_android_plugin("io.github.ohavs.hebrewpdf", "HostPlugin")?));
            Ok(())
        })
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    #[cfg(windows)]
    alive::before(&context.config().identifier);
    // Already while the window is made, another file may be opened
    let builder = tauri::Builder::default().manage(files::Files::new());
    // One window for all documents, so this has to be the first to know
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, folder| files::open_another(app, args, folder)));
    // Asked only when someone saves over a file they dropped here or picked, and the app has just asked them itself
    #[cfg(windows)]
    let builder = builder.on_permission_request(|_, kind| match kind {
        tauri::webview::PermissionKind::FileSystemAccess => tauri::webview::PermissionResponse::Allow,
        _ => tauri::webview::PermissionResponse::Default,
    });
    #[cfg(windows)]
    let builder = builder.on_window_event(|_, event| {
        if let tauri::WindowEvent::CloseRequested { .. } = event {
            alive::closing();
        }
    });
    let builder = builder.plugin(tauri_plugin_opener::init());
    #[cfg(target_os = "android")]
    let builder = builder.plugin(android_plugin());
    builder
        .register_asynchronous_uri_scheme_protocol("opened", files::serve_opened)
        .setup(files::setup)
        .invoke_handler(tauri::generate_handler![
            alive::interface_ready,
            alive::closing_heard,
            files::stage_file,
            files::stage_chunk,
            files::save_to_downloads,
            files::save_over,
            files::share_file,
            files::print_file,
            files::take_opened_file,
            files::set_system_bars,
            files::haptic,
            files::catch_back,
            print::list_printers,
            print::print_images,
            default_app::is_default_app,
            default_app::choose_default_app,
            updates::check_update,
            updates::install_update,
        ])
        .run(context)
        .expect("the app could not start");
}
