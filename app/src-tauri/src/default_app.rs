//! Whether PDF files open in this app, and the way to make them.
//! No app may take the role by itself; the system asks the person.

#[cfg(windows)]
mod windows {
    use std::ptr::{null, null_mut};

    use tauri::AppHandle;
    use tauri_plugin_opener::OpenerExt;
    use windows_sys::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};
    use windows_sys::Win32::UI::Shell::{
        AssocQueryStringW, SHChangeNotify, ASSOCF_NONE, ASSOCSTR_EXECUTABLE, SHCNE_ASSOCCHANGED, SHCNF_IDLIST,
    };

    use crate::print::wide;
    use crate::{Failure, Outcome};

    // Names in the registry, from before the app was called PDFresh. Nobody sees
    // them, and what the person chose is kept under them.
    const NAME: &str = "Hebrew PDF Editor";
    const CLASS: &str = r"Software\Classes\HebrewPdfEditor.pdf";
    const CAPABILITIES: &str = r"Software\Hebrew PDF Editor\Capabilities";

    #[tauri::command]
    pub fn is_default_app() -> Outcome<bool> {
        let mut path = [0u16; 1024];
        let mut len = path.len() as u32;
        let (pdf, open) = (wide(".pdf"), wide("open"));
        // SAFETY: both strings end in a zero, and `len` is the buffer's length.
        let result = unsafe {
            AssocQueryStringW(ASSOCF_NONE, ASSOCSTR_EXECUTABLE, pdf.as_ptr(), open.as_ptr(), path.as_mut_ptr(), &mut len)
        };
        if result != 0 {
            return Ok(false); // nothing opens PDF files yet
        }
        let opens = String::from_utf16_lossy(&path[..(len as usize).saturating_sub(1)]);
        Ok(opens.to_lowercase() == std::env::current_exe()?.to_string_lossy().to_lowercase())
    }

    fn write(key: &str, name: &str, value: &str) -> Outcome<()> {
        let (key, name, value) = (wide(key), wide(name), wide(value));
        // SAFETY: all three end in a zero, and the size counts the value's own.
        let result = unsafe {
            RegSetKeyValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr(), REG_SZ, value.as_ptr().cast(), value.len() as u32 * 2)
        };
        if result == 0 { Ok(()) } else { Err(Failure(format!("the registry refused: {result}"))) }
    }

    /// List the app among those that Windows offers for PDF files.
    pub fn register() -> Outcome<()> {
        let exe = std::env::current_exe()?.to_string_lossy().into_owned();
        write(CLASS, "", "PDF")?;
        write(&format!(r"{CLASS}\DefaultIcon"), "", &format!("{exe},0"))?;
        write(&format!(r"{CLASS}\shell\open\command"), "", &format!("\"{exe}\" \"%1\""))?;
        write(CAPABILITIES, "ApplicationName", "PDFresh")?;
        write(CAPABILITIES, "ApplicationDescription", "קורא ועורך PDF")?;
        write(CAPABILITIES, "ApplicationIcon", &format!("{exe},0"))?;
        write(&format!(r"{CAPABILITIES}\FileAssociations"), ".pdf", "HebrewPdfEditor.pdf")?;
        write(r"Software\RegisteredApplications", NAME, CAPABILITIES)?;
        // SAFETY: this event takes no items.
        unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED as i32, SHCNF_IDLIST, null(), null_mut::<core::ffi::c_void>()) };
        Ok(())
    }

    #[tauri::command]
    pub async fn choose_default_app(app: AppHandle) -> Outcome<()> {
        register()?;
        app.opener().open_url("ms-settings:defaultapps?registeredAppUser=Hebrew%20PDF%20Editor", None::<&str>)?;
        Ok(())
    }

    #[cfg(test)]
    mod tests {
        #[test]
        fn windows_lists_the_app() {
            super::register().unwrap();
            super::is_default_app().unwrap();
        }
    }
}
#[cfg(windows)]
pub use windows::*;

#[cfg(target_os = "android")]
mod android {
    use serde::Deserialize;
    use serde_json::{json, Value};
    use tauri::State;

    use crate::{Android, Outcome};

    #[tauri::command]
    pub async fn is_default_app(android: State<'_, Android>) -> Outcome<bool> {
        #[derive(Deserialize)]
        struct Answer {
            mine: bool,
        }
        Ok(android.0.run_mobile_plugin_async::<Answer>("isDefaultApp", json!({})).await?.mine)
    }

    #[tauri::command]
    pub async fn choose_default_app(android: State<'_, Android>) -> Outcome<()> {
        android.0.run_mobile_plugin_async::<Value>("chooseDefaultApp", json!({})).await?;
        Ok(())
    }
}
#[cfg(target_os = "android")]
pub use android::*;

#[cfg(not(any(windows, target_os = "android")))]
mod elsewhere {
    #[tauri::command]
    pub fn is_default_app() -> bool {
        false
    }
    #[tauri::command]
    pub fn choose_default_app() {}
}
#[cfg(not(any(windows, target_os = "android")))]
pub use elsewhere::*;
