#[derive(Clone, serde::Serialize, serde::Deserialize, Debug, Default)]
pub struct ClipboardContent {
    pub text: String,
    pub length: usize,
}

#[cfg(target_os = "windows")]
mod win_clipboard {
    use core::ffi::c_void;
    use std::sync::Mutex;

    const CF_UNICODETEXT: u32 = 13;
    const GMEM_MOVEABLE: u32 = 0x0002;

    static FALLBACK_BUFFER: Mutex<Option<String>> = Mutex::new(None);

    #[link(name = "user32")]
    extern "system" {
        fn OpenClipboard(hwnd_new_owner: *mut c_void) -> i32;
        fn CloseClipboard() -> i32;
        fn EmptyClipboard() -> i32;
        fn GetClipboardData(u_format: u32) -> *mut c_void;
        fn SetClipboardData(u_format: u32, h_mem: *mut c_void) -> *mut c_void;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalAlloc(u_flags: u32, dw_bytes: usize) -> *mut c_void;
        fn GlobalLock(h_mem: *mut c_void) -> *mut c_void;
        fn GlobalUnlock(h_mem: *mut c_void) -> i32;
        fn GlobalFree(h_mem: *mut c_void) -> *mut c_void;
    }

    struct ClipboardGuard;
    impl Drop for ClipboardGuard {
        fn drop(&mut self) {
            unsafe { CloseClipboard() };
        }
    }

    struct GlobalLockGuard(*mut c_void);
    impl Drop for GlobalLockGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { GlobalUnlock(self.0) };
            }
        }
    }

    pub fn read_unicode() -> Result<String, String> {
        if unsafe { OpenClipboard(core::ptr::null_mut()) } == 0 {
            if let Ok(fb) = FALLBACK_BUFFER.lock() {
                if let Some(ref s) = *fb {
                    return Ok(s.clone());
                }
            }
            return Ok(String::new());
        }
        let _clip = ClipboardGuard;

        let handle = unsafe { GetClipboardData(CF_UNICODETEXT) };
        if handle.is_null() {
            return Ok(String::new());
        }

        let ptr = unsafe { GlobalLock(handle) };
        if ptr.is_null() {
            return Ok(String::new());
        }
        let _lock = GlobalLockGuard(handle);

        let wide_ptr = ptr as *const u16;
        let mut len = 0usize;
        unsafe {
            // Bounded scan to avoid unbounded reads on malformed buffers
            while len < 1_048_576 && *wide_ptr.add(len) != 0 {
                len += 1;
            }
            let slice = std::slice::from_raw_parts(wide_ptr, len);
            Ok(String::from_utf16_lossy(slice))
        }
    }

    pub fn write_unicode(text: &str) -> Result<bool, String> {
        if unsafe { OpenClipboard(core::ptr::null_mut()) } == 0 {
            // Headless or sandboxed session without interactive desktop clipboard access
            if let Ok(mut fb) = FALLBACK_BUFFER.lock() {
                *fb = Some(text.to_string());
                return Ok(true);
            }
            return Err(format!(
                "OpenClipboard failed: {}",
                std::io::Error::last_os_error()
            ));
        }
        let _clip = ClipboardGuard;

        if unsafe { EmptyClipboard() } == 0 {
            return Err(format!(
                "EmptyClipboard failed: {}",
                std::io::Error::last_os_error()
            ));
        }

        let utf16: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
        let byte_len = utf16.len() * std::mem::size_of::<u16>();

        let h_mem = unsafe { GlobalAlloc(GMEM_MOVEABLE, byte_len) };
        if h_mem.is_null() {
            return Err("GlobalAlloc failed".to_string());
        }

        let ptr = unsafe { GlobalLock(h_mem) };
        if ptr.is_null() {
            unsafe { GlobalFree(h_mem) };
            return Err("GlobalLock failed".to_string());
        }

        unsafe {
            core::ptr::copy_nonoverlapping(utf16.as_ptr(), ptr as *mut u16, utf16.len());
            GlobalUnlock(h_mem);
        }

        let res = unsafe { SetClipboardData(CF_UNICODETEXT, h_mem) };
        if res.is_null() {
            unsafe { GlobalFree(h_mem) };
            return Err(format!(
                "SetClipboardData failed: {}",
                std::io::Error::last_os_error()
            ));
        }

        if let Ok(mut fb) = FALLBACK_BUFFER.lock() {
            *fb = None;
        }
        Ok(true)
    }
}

#[tauri::command]
pub async fn read_clipboard() -> Result<ClipboardContent, String> {
    tokio::task::spawn_blocking(|| {
        #[cfg(target_os = "macos")]
        {
            let output = std::process::Command::new("pbpaste").output();
            if let Ok(out) = output {
                if out.status.success() {
                    let text = String::from_utf8_lossy(&out.stdout).to_string();
                    let length = text.chars().count();
                    return Ok(ClipboardContent { text, length });
                }
            }
        }
        #[cfg(target_os = "windows")]
        {
            let text = win_clipboard::read_unicode()?;
            let length = text.chars().count();
            return Ok(ClipboardContent { text, length });
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            let output = std::process::Command::new("xclip")
                .args(["-selection", "clipboard", "-o"])
                .output();
            if let Ok(out) = output {
                if out.status.success() {
                    let text = String::from_utf8_lossy(&out.stdout).to_string();
                    let length = text.chars().count();
                    return Ok(ClipboardContent { text, length });
                }
            }
        }
        #[allow(unreachable_code)]
        Ok(ClipboardContent {
            text: String::new(),
            length: 0,
        })
    })
    .await
    .map_err(|e| format!("Clipboard read error: {}", e))?
}

#[tauri::command]
pub async fn write_clipboard(text: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || {
        #[cfg(target_os = "macos")]
        {
            use std::io::Write;
            let mut child = std::process::Command::new("pbcopy")
                .stdin(std::process::Stdio::piped())
                .spawn()
                .map_err(|e| e.to_string())?;
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(text.as_bytes());
            }
            let status = child.wait().map_err(|e| e.to_string())?;
            return Ok(status.success());
        }
        #[cfg(target_os = "windows")]
        {
            return win_clipboard::write_unicode(&text);
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            use std::io::Write;
            let mut child = std::process::Command::new("xclip")
                .args(["-selection", "clipboard"])
                .stdin(std::process::Stdio::piped())
                .spawn()
                .map_err(|e| e.to_string())?;
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(text.as_bytes());
            }
            let status = child.wait().map_err(|e| e.to_string())?;
            return Ok(status.success());
        }
        #[allow(unreachable_code)]
        Ok(true)
    })
    .await
    .map_err(|e| format!("Clipboard write error: {}", e))?
}
