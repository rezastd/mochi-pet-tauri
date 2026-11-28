#[derive(Clone, serde::Serialize, serde::Deserialize, Debug, Default)]
pub struct ActiveAppInfo {
    pub app_name: String,
    pub window_title: String,
}

#[cfg(target_os = "windows")]
mod win_active_app {
    use super::ActiveAppInfo;
    use core::ffi::c_void;

    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;

    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> *mut c_void;
        fn GetWindowTextW(hwnd: *mut c_void, lp_string: *mut u16, n_max_count: i32) -> i32;
        fn GetWindowThreadProcessId(hwnd: *mut c_void, lpdw_process_id: *mut u32) -> u32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(
            dw_desired_access: u32,
            b_inherit_handle: i32,
            dw_process_id: u32,
        ) -> *mut c_void;
        fn QueryFullProcessImageNameW(
            h_process: *mut c_void,
            dw_flags: u32,
            lp_exe_name: *mut u16,
            lpdw_size: *mut u32,
        ) -> i32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    pub fn get_active_app_windows() -> ActiveAppInfo {
        let hwnd = unsafe { GetForegroundWindow() };
        if hwnd.is_null() {
            return ActiveAppInfo {
                app_name: "Desktop".to_string(),
                window_title: String::new(),
            };
        }

        let mut title_buf = vec![0u16; 512];
        let title_len =
            unsafe { GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32) };
        let window_title = if title_len > 0 {
            String::from_utf16_lossy(&title_buf[..title_len as usize])
                .trim()
                .to_string()
        } else {
            String::new()
        };

        let mut pid: u32 = 0;
        unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
        let mut app_name = String::new();

        if pid != 0 {
            let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
            if !handle.is_null() {
                let mut path_buf = vec![0u16; 1024];
                let mut path_len = path_buf.len() as u32;
                let ok = unsafe {
                    QueryFullProcessImageNameW(handle, 0, path_buf.as_mut_ptr(), &mut path_len)
                };
                unsafe { CloseHandle(handle) };
                if ok != 0 && path_len > 0 {
                    let full_path = String::from_utf16_lossy(&path_buf[..path_len as usize]);
                    if let Some(stem) = std::path::Path::new(&full_path)
                        .file_stem()
                        .and_then(|s| s.to_str())
                    {
                        app_name = stem.trim().to_string();
                    }
                }
            }
        }

        if app_name.is_empty() {
            app_name = "Desktop".to_string();
        }

        ActiveAppInfo {
            app_name,
            window_title,
        }
    }
}

#[tauri::command]
pub async fn get_active_app() -> Result<ActiveAppInfo, String> {
    tokio::task::spawn_blocking(|| {
        #[cfg(target_os = "macos")]
        {
            let script = r#"
            tell application "System Events"
                set p to first application process whose frontmost is true
                set pName to name of p
                set wTitle to ""
                try
                    set wTitle to title of front window of p
                end try
                return pName & ":::" & wTitle
            end tell
            "#;
            let output = std::process::Command::new("osascript")
                .arg("-e")
                .arg(script)
                .output();

            if let Ok(out) = output {
                if out.status.success() {
                    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
                    let parts: Vec<&str> = text.split(":::").collect();
                    let app_name = parts.first().unwrap_or(&"").trim().to_string();
                    let window_title = parts.get(1).unwrap_or(&"").trim().to_string();
                    return Ok(ActiveAppInfo {
                        app_name,
                        window_title,
                    });
                }
            }
            Ok(ActiveAppInfo {
                app_name: "Desktop".to_string(),
                window_title: String::new(),
            })
        }
        #[cfg(target_os = "windows")]
        {
            Ok(win_active_app::get_active_app_windows())
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            Ok(ActiveAppInfo {
                app_name: "Desktop".to_string(),
                window_title: String::new(),
            })
        }
    })
    .await
    .map_err(|e| format!("Failed to get active app: {}", e))?
}
