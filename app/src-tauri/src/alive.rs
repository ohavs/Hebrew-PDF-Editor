//! What the window shows is drawn by WebView2, in processes of its own. They may
//! not come up, as when those of the last run are stuck, and they may die. The
//! window then stays white or black, and even its X does nothing: closing is for
//! the interface to decide, and there is no interface. This gets the app out of
//! that from outside. Windows only.

/// The interface has something to show, and the window may be seen.
#[tauri::command]
pub fn interface_ready(window: tauri::WebviewWindow) {
    #[cfg(windows)]
    system::ready(&window);
    #[cfg(not(windows))]
    let _ = window;
}

/// The interface knows that the window is to be closed, and does the rest.
#[tauri::command]
pub fn closing_heard() {
    #[cfg(windows)]
    system::heard();
}

#[cfg(windows)]
pub use system::{before, closing, mind};

#[cfg(windows)]
mod system {
    use std::process::Command;
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering::SeqCst};
    use std::sync::OnceLock;
    use std::thread;
    use std::time::{Duration, Instant};

    use tauri::WebviewWindow;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PROCESS_FAILED_KIND, COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED,
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
    };
    use webview2_com::ProcessFailedEventHandler;
    use windows_sys::Wdk::System::Threading::{NtQueryInformationProcess, ProcessCommandLineInformation};
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE, UNICODE_STRING, WAIT_OBJECT_0};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::Threading::{
        GetCurrentProcess, OpenMutexW, OpenProcess, TerminateProcess, WaitForSingleObject,
        PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE, SYNCHRONIZATION_SYNCHRONIZE,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetSystemMetrics, MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONWARNING, MB_OK, MB_RIGHT, MB_RTLREADING,
        MB_SETFOREGROUND, MB_TOPMOST, MB_YESNO, MESSAGEBOX_STYLE, SM_SHUTTINGDOWN,
    };

    use crate::print::wide;

    /// Told to the process that takes over: which start in a row it is, and whose end to wait for.
    const TRY: &str = "PDFRESH_TRY";
    const AFTER: &str = "PDFRESH_AFTER";
    const TRIES: u32 = 3;

    struct Start {
        at: Instant,
        tries: u32,
        identifier: String,
    }
    static START: OnceLock<Start> = OnceLock::new();
    static READY: AtomicBool = AtomicBool::new(false);
    static HEARD: AtomicBool = AtomicBool::new(false);
    static WAITING: AtomicBool = AtomicBool::new(false);
    static RELOADS: AtomicU32 = AtomicU32::new(0);

    struct Process(HANDLE);
    impl Drop for Process {
        fn drop(&mut self) {
            // SAFETY: opened by `open`, and closed only here
            unsafe { CloseHandle(self.0) };
        }
    }
    impl Process {
        fn open(id: u32) -> Option<Self> {
            let rights = PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE | PROCESS_TERMINATE;
            // SAFETY: takes no pointers
            let handle = unsafe { OpenProcess(rights, 0, id) };
            (!handle.is_null()).then_some(Self(handle))
        }
        fn ended_within(&self, time: Duration) -> bool {
            // SAFETY: the handle is open
            unsafe { WaitForSingleObject(self.0, time.as_millis() as u32) == WAIT_OBJECT_0 }
        }
        fn end(&self) {
            // SAFETY: the handle is open
            unsafe { TerminateProcess(self.0, 1) };
        }
        fn command_line(&self) -> String {
            // Room for the longest there is, 32,767 characters, after the header
            let mut room = vec![0u64; 8200];
            let mut used = 0;
            // SAFETY: the length is that of the room. What is written there is a
            // UNICODE_STRING whose text lies in the same room, after it
            unsafe {
                let size = (room.len() * 8) as u32;
                let to = room.as_mut_ptr().cast();
                if NtQueryInformationProcess(self.0, ProcessCommandLineInformation, to, size, &mut used) < 0 {
                    return String::new();
                }
                let text = &*room.as_ptr().cast::<UNICODE_STRING>();
                if text.Buffer.is_null() {
                    return String::new();
                }
                String::from_utf16_lossy(std::slice::from_raw_parts(text.Buffer, text.Length as usize / 2))
            }
        }
    }

    /// The web view's processes that keep this app's data, whichever run of it started them.
    fn engines(identifier: &str) -> Vec<Process> {
        let mut found = Vec::new();
        // SAFETY: the entry says its own size, and the snapshot is closed after its last use
        unsafe {
            let all = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if all == INVALID_HANDLE_VALUE {
                return found;
            }
            let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
            let mut more = Process32FirstW(all, &mut entry);
            while more != 0 {
                let name = String::from_utf16_lossy(&entry.szExeFile);
                if name.trim_end_matches('\0').eq_ignore_ascii_case("msedgewebview2.exe") {
                    found.extend(Process::open(entry.th32ProcessID).filter(|p| p.command_line().contains(identifier)));
                }
                more = Process32NextW(all, &mut entry);
            }
            CloseHandle(all);
        }
        found
    }

    /// The app is open already, and the engines are its own. The single instance plugin holds this while it is.
    fn another_is_open(identifier: &str) -> bool {
        let name = wide(&format!("{identifier}-sim"));
        // SAFETY: the name ends with a zero
        unsafe {
            let held = OpenMutexW(SYNCHRONIZATION_SYNCHRONIZE, 0, name.as_ptr());
            if held.is_null() {
                return false;
            }
            CloseHandle(held);
        }
        true
    }

    fn take(name: &str) -> Option<u32> {
        let value = std::env::var(name).ok()?.parse().ok();
        std::env::remove_var(name);
        value
    }

    /// Before the window is made. A web view that still runs for an app that has
    /// ended would be taken for the new one's, and if it is stuck, waited for
    /// without end. It gets a while to finish its writing, and then it has to go.
    pub fn before(identifier: &str) {
        let tries = take(TRY).unwrap_or(0);
        if let Some(last) = take(AFTER).and_then(Process::open) {
            last.ended_within(Duration::from_secs(10));
        }
        if !another_is_open(identifier) {
            let left = engines(identifier);
            let until = Instant::now() + Duration::from_secs(4);
            let ended = |p: &Process| p.ended_within(until.saturating_duration_since(Instant::now()));
            if left.iter().filter(|p| !ended(p)).count() > 0 && !another_is_open(identifier) {
                left.iter().for_each(Process::end);
                left.iter().for_each(|p| { p.ended_within(Duration::from_secs(2)); });
            }
        }
        let _ = START.set(Start { at: Instant::now(), tries, identifier: identifier.to_owned() });
        thread::spawn(move || {
            // Later tries get longer, for a computer that is only slow
            let patience = Duration::from_secs(if tries == 0 { 20 } else { 45 });
            thread::sleep(patience);
            if !READY.load(SeqCst) {
                again(tries + 1);
            }
        });
    }

    /// Ends this run, and the engines with it, and starts another in its place.
    fn again(tries: u32) {
        // SAFETY: takes no pointers
        if unsafe { GetSystemMetrics(SM_SHUTTINGDOWN) } != 0 {
            leave();
        }
        end_engines();
        if tries < TRIES {
            if let Ok(app) = std::env::current_exe() {
                let mut next = Command::new(app);
                next.args(std::env::args_os().skip(1)).env(TRY, tries.to_string()).env(AFTER, std::process::id().to_string());
                if tries + 1 == TRIES {
                    // The graphics card's driver is what is left to suspect
                    next.env("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "--disable-gpu");
                }
                if next.spawn().is_ok() {
                    leave();
                }
            }
        }
        say(
            "PDFresh לא הצליח לעלות.\nכדאי להפעיל את המחשב מחדש ולנסות שוב. אם זה חוזר, אפשר להתקין מחדש את Microsoft Edge WebView2 Runtime, שהתוכנה נשענת עליו.",
            MB_OK,
        );
        leave();
    }

    fn end_engines() {
        if let Some(start) = START.get() {
            engines(&start.identifier).iter().for_each(Process::end);
        }
    }

    /// At once: an orderly end waits for the web view, which is what does not answer.
    fn leave() -> ! {
        // SAFETY: ends this very process
        unsafe { TerminateProcess(GetCurrentProcess(), 0) };
        std::process::abort()
    }

    fn say(text: &str, buttons: MESSAGEBOX_STYLE) -> i32 {
        let (text, title) = (wide(text), wide("PDFresh"));
        let style = buttons | MB_ICONWARNING | MB_SETFOREGROUND | MB_TOPMOST | MB_RTLREADING | MB_RIGHT;
        // SAFETY: both texts end with a zero and outlive the call
        unsafe { MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), style) }
    }

    /// Once there is a web view: what to do when it dies, and when it is slow to draw.
    pub fn mind(window: &WebviewWindow) {
        let _ = window.with_webview(|view| {
            // SAFETY: on the thread that made the web view, as its calls must be
            unsafe {
                let Ok(core) = view.controller().CoreWebView2() else { return };
                let failed = ProcessFailedEventHandler::create(Box::new(|core, what| {
                    let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                    if let Some(what) = what {
                        what.ProcessFailedKind(&mut kind)?;
                    }
                    match kind {
                        COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => {
                            let start = START.get();
                            let soon = start.is_some_and(|s| s.at.elapsed() < Duration::from_secs(60));
                            again(if soon { start.map_or(0, |s| s.tries) + 1 } else { 1 });
                        }
                        // Not without end, if it is the page that brings it down
                        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED if RELOADS.fetch_add(1, SeqCst) < 3 => {
                            if let Some(core) = core {
                                core.Reload()?;
                            }
                        }
                        _ => {}
                    }
                    Ok(())
                }));
                let _ = core.add_ProcessFailed(&failed, &mut 0);
            }
        });
        let window = window.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(1500));
            show(&window);
        });
    }

    fn show(window: &WebviewWindow) {
        if !window.is_visible().unwrap_or(false) {
            let _ = window.show();
            let _ = window.set_focus();
        }
    }

    pub fn ready(window: &WebviewWindow) {
        READY.store(true, SeqCst);
        show(window);
    }

    /// The window was asked to close. The interface may have a question of its
    /// own first, or something to save; if it does not even hear, the user decides.
    pub fn closing() {
        HEARD.store(false, SeqCst);
        if WAITING.swap(true, SeqCst) {
            return;
        }
        thread::spawn(|| {
            thread::sleep(Duration::from_secs(4));
            if !HEARD.load(SeqCst) && say(
                "PDFresh לא מגיב. לסגור אותו בכל זאת?\nשינויים מהרגעים האחרונים עלולים ללכת לאיבוד.",
                MB_YESNO | MB_DEFBUTTON2,
            ) == IDYES
            {
                end_engines();
                leave();
            }
            WAITING.store(false, SeqCst);
        });
    }

    pub fn heard() {
        HEARD.store(true, SeqCst);
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn a_process_is_known_by_its_command_line_and_can_be_ended() {
            let mut child = Command::new("ping").args(["-n", "60", "127.0.0.1"]).stdout(std::process::Stdio::null()).spawn().unwrap();
            let process = Process::open(child.id()).unwrap();
            assert!(process.command_line().contains("127.0.0.1"), "{}", process.command_line());
            assert!(!process.ended_within(Duration::from_millis(50)));
            process.end();
            assert!(process.ended_within(Duration::from_secs(5)));
            child.wait().unwrap();
            assert!(engines("an app that is not there").is_empty());
            assert!(!another_is_open("an app that is not there"));
        }
    }
}
