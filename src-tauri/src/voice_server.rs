use crate::cmd_util::new_hidden_command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Emitter, Manager};

const VOICE_SERVER_PORT: u16 = 8765;
static VOICE_SERVER_CHILD: Mutex<Option<std::process::Child>> = Mutex::new(None);
static VOICE_SERVER_SHUTTING_DOWN: AtomicBool = AtomicBool::new(false);

#[cfg(target_os = "windows")]
mod win_job {
    use core::ffi::c_void;
    use std::os::windows::io::AsRawHandle;

    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x2000;
    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION: u32 = 9;

    #[repr(C)]
    struct IoCounters {
        read_operation_count: u64,
        write_operation_count: u64,
        other_operation_count: u64,
        read_transfer_count: u64,
        write_transfer_count: u64,
        other_transfer_count: u64,
    }

    #[repr(C)]
    struct JobObjectBasicLimitInformation {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }

    #[repr(C)]
    struct JobObjectExtendedLimitInformation {
        basic_limit_information: JobObjectBasicLimitInformation,
        io_info: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(lp_job_attributes: *mut c_void, lp_name: *const u16) -> *mut c_void;
        fn SetInformationJobObject(
            h_job: *mut c_void,
            job_object_information_class: u32,
            lp_job_object_information: *const c_void,
            cb_job_object_information_length: u32,
        ) -> i32;
        fn AssignProcessToJobObject(h_job: *mut c_void, h_process: *mut c_void) -> i32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    pub struct JobHandle(usize);

    impl Drop for JobHandle {
        fn drop(&mut self) {
            if self.0 != 0 {
                unsafe { CloseHandle(self.0 as *mut c_void) };
            }
        }
    }

    pub fn attach_child_to_kill_on_close_job(child: &std::process::Child) -> Option<JobHandle> {
        let h_job = unsafe { CreateJobObjectW(core::ptr::null_mut(), core::ptr::null()) };
        if h_job.is_null() {
            return None;
        }
        let mut info: JobObjectExtendedLimitInformation = unsafe { core::mem::zeroed() };
        info.basic_limit_information.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let ok = unsafe {
            SetInformationJobObject(
                h_job,
                JOB_OBJECT_EXTENDED_LIMIT_INFORMATION,
                &info as *const _ as *const c_void,
                std::mem::size_of::<JobObjectExtendedLimitInformation>() as u32,
            )
        };
        if ok == 0 {
            unsafe { CloseHandle(h_job) };
            return None;
        }
        let h_proc = child.as_raw_handle() as *mut c_void;
        if unsafe { AssignProcessToJobObject(h_job, h_proc) } == 0 {
            unsafe { CloseHandle(h_job) };
            return None;
        }
        Some(JobHandle(h_job as usize))
    }
}

#[cfg(target_os = "windows")]
static VOICE_SERVER_JOB: Mutex<Option<win_job::JobHandle>> = Mutex::new(None);

#[derive(Clone, serde::Serialize, serde::Deserialize, Debug, Default)]
pub struct VoiceServerStatus {
    pub running: bool,
    pub healthy: bool,
    pub managed: bool,
    pub port: u16,
    pub mode: String,
    pub detail: String,
}

fn is_voice_server_healthy() -> bool {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], VOICE_SERVER_PORT));
    std::net::TcpStream::connect_timeout(&addr, Duration::from_millis(500)).is_ok()
}

fn find_project_roots(app: &tauri::AppHandle) -> Vec<std::path::PathBuf> {
    let mut roots = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        roots.push(cwd.clone());
        if let Some(parent) = cwd.parent() {
            roots.push(parent.to_path_buf());
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        let mut cur = exe.parent().map(|p| p.to_path_buf());
        for _ in 0..5 {
            if let Some(dir) = cur {
                roots.push(dir.clone());
                cur = dir.parent().map(|p| p.to_path_buf());
            } else {
                break;
            }
        }
    }
    if let Ok(res_dir) = app.path().resource_dir() {
        roots.push(res_dir);
    }
    if let Some(repo_root) = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).parent() {
        roots.push(repo_root.to_path_buf());
    }
    roots
}

fn resolve_voice_server_command(app: &tauri::AppHandle) -> Option<(std::process::Command, String)> {
    let roots = find_project_roots(app);

    #[cfg(target_os = "windows")]
    let sidecar_name = "mochi-voice-server.exe";
    #[cfg(not(target_os = "windows"))]
    let sidecar_name = "mochi-voice-server";

    for root in &roots {
        for candidate in [
            root.join(sidecar_name),
            root.join("resources").join(sidecar_name),
            root.join("server").join("dist").join(sidecar_name),
        ] {
            if candidate.is_file() {
                let mut cmd = new_hidden_command(candidate.to_string_lossy().as_ref());
                cmd.args([
                    "--host",
                    "127.0.0.1",
                    "--port",
                    &VOICE_SERVER_PORT.to_string(),
                ]);
                cmd.current_dir(root);
                return Some((cmd, format!("sidecar: {}", candidate.display())));
            }
        }
    }

    let mut script_and_root: Option<(std::path::PathBuf, std::path::PathBuf)> = None;
    for root in &roots {
        let direct = root.join("server").join("example_server.py");
        if direct.is_file() {
            script_and_root = Some((direct, root.clone()));
            break;
        }
        let res_script = root.join("example_server.py");
        if res_script.is_file() {
            script_and_root = Some((res_script, root.clone()));
            break;
        }
    }

    let (script_path, work_root) = script_and_root?;

    #[cfg(target_os = "windows")]
    let py_candidates: Vec<std::path::PathBuf> = vec![
        work_root
            .join("server")
            .join(".venv")
            .join("Scripts")
            .join("python.exe"),
        work_root.join(".venv").join("Scripts").join("python.exe"),
    ];
    #[cfg(not(target_os = "windows"))]
    let py_candidates: Vec<std::path::PathBuf> = vec![
        work_root.join("server").join(".venv").join("bin").join("python"),
        work_root.join("server").join(".venv").join("bin").join("python3"),
        work_root.join(".venv").join("bin").join("python"),
        std::path::PathBuf::from("/opt/homebrew/bin/python3"),
        std::path::PathBuf::from("/usr/local/bin/python3"),
        std::path::PathBuf::from("/usr/bin/python3"),
    ];

    let python_exe = py_candidates
        .into_iter()
        .find(|p| p.is_file())
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| {
            if cfg!(target_os = "windows") {
                "python".to_string()
            } else {
                "python3".to_string()
            }
        });

    let mut cmd = new_hidden_command(&python_exe);
    cmd.args([
        "-u",
        script_path.to_string_lossy().as_ref(),
        "--host",
        "127.0.0.1",
        "--port",
        &VOICE_SERVER_PORT.to_string(),
    ]);
    cmd.current_dir(&work_root);
    cmd.env("PYTHONIOENCODING", "utf-8");

    Some((cmd, format!("python ({})", python_exe)))
}

pub fn current_voice_server_status() -> VoiceServerStatus {
    let mut managed = false;
    let mut child_alive = false;
    if let Ok(mut lock) = VOICE_SERVER_CHILD.lock() {
        if let Some(child) = lock.as_mut() {
            match child.try_wait() {
                Ok(None) => {
                    managed = true;
                    child_alive = true;
                }
                _ => {
                    *lock = None;
                }
            }
        }
    }
    let healthy = is_voice_server_healthy();
    VoiceServerStatus {
        running: child_alive || healthy,
        healthy,
        managed,
        port: VOICE_SERVER_PORT,
        mode: if managed {
            "managed".to_string()
        } else if healthy {
            "external".to_string()
        } else {
            "stopped".to_string()
        },
        detail: if healthy {
            format!("Listening on 127.0.0.1:{}", VOICE_SERVER_PORT)
        } else if child_alive {
            "Starting up (warming faster-whisper)...".to_string()
        } else {
            "Voice server not running".to_string()
        },
    }
}

pub fn start_or_ensure_voice_server(app: &tauri::AppHandle) -> Result<VoiceServerStatus, String> {
    if VOICE_SERVER_SHUTTING_DOWN.load(Ordering::SeqCst) {
        return Ok(current_voice_server_status());
    }

    if let Ok(mut lock) = VOICE_SERVER_CHILD.lock() {
        if let Some(child) = lock.as_mut() {
            if matches!(child.try_wait(), Ok(None)) {
                return Ok(current_voice_server_status());
            }
            *lock = None;
        }
    }

    if is_voice_server_healthy() {
        return Ok(current_voice_server_status());
    }

    let Some((mut cmd, mode_desc)) = resolve_voice_server_command(app) else {
        return Err("Could not locate server/example_server.py or bundled voice server".to_string());
    };

    cmd.stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());

    let child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn voice server ({}): {}", mode_desc, e))?;

    #[cfg(target_os = "windows")]
    if let Ok(mut job_lock) = VOICE_SERVER_JOB.lock() {
        *job_lock = win_job::attach_child_to_kill_on_close_job(&child);
    }

    if let Ok(mut lock) = VOICE_SERVER_CHILD.lock() {
        *lock = Some(child);
    }

    Ok(VoiceServerStatus {
        running: true,
        healthy: is_voice_server_healthy(),
        managed: true,
        port: VOICE_SERVER_PORT,
        mode: mode_desc,
        detail: "Spawned managed voice server".to_string(),
    })
}

pub fn stop_voice_server() {
    VOICE_SERVER_SHUTTING_DOWN.store(true, Ordering::SeqCst);
    if let Ok(mut lock) = VOICE_SERVER_CHILD.lock() {
        if let Some(mut child) = lock.take() {
            #[cfg(target_os = "windows")]
            {
                let pid = child.id().to_string();
                let _ = new_hidden_command("taskkill")
                    .args(["/F", "/T", "/PID", &pid])
                    .output();
            }
            let _ = child.kill();
            let _ = child.wait();
        }
    }
    #[cfg(target_os = "windows")]
    if let Ok(mut job_lock) = VOICE_SERVER_JOB.lock() {
        *job_lock = None;
    }
}

pub fn spawn_voice_server_watchdog(app_handle: tauri::AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            if VOICE_SERVER_SHUTTING_DOWN.load(Ordering::SeqCst) {
                break;
            }
            let app_clone = app_handle.clone();
            let res = tokio::task::spawn_blocking(move || {
                let st = start_or_ensure_voice_server(&app_clone);
                (st, current_voice_server_status())
            })
            .await;
            if let Ok((_res, status)) = res {
                let _ = app_handle.emit("voice_server_status", status);
            }
            tokio::time::sleep(Duration::from_secs(5)).await;
        }
    });
}

#[tauri::command]
pub async fn get_voice_server_status() -> Result<VoiceServerStatus, String> {
    tokio::task::spawn_blocking(current_voice_server_status)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn restart_voice_server(app: tauri::AppHandle) -> Result<VoiceServerStatus, String> {
    tokio::task::spawn_blocking(move || {
        stop_voice_server();
        std::thread::sleep(Duration::from_millis(250));
        VOICE_SERVER_SHUTTING_DOWN.store(false, Ordering::SeqCst);
        start_or_ensure_voice_server(&app)
    })
    .await
    .map_err(|e| e.to_string())?
}
