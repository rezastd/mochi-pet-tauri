use device_query::{DeviceQuery, DeviceState};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

#[derive(Clone, serde::Serialize)]
pub struct IdleEvent {
    pub seconds: u64,
}

static IS_FULLSCREEN_HEIGHT: AtomicBool = AtomicBool::new(false);

#[derive(Clone, serde::Serialize, serde::Deserialize)]
pub struct FullscreenHeightStatus {
    pub is_fullscreen_height: bool,
    pub width: f64,
    pub height: f64,
    pub screen_height: f64,
}

pub fn apply_window_bounds(
    win: &tauri::WebviewWindow,
    is_fullscreen_height: bool,
) -> Result<FullscreenHeightStatus, String> {
    let monitor = win
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| win.primary_monitor().ok().flatten())
        .ok_or_else(|| "No monitor found".to_string())?;

    let scale = monitor.scale_factor();
    let mon_size = monitor.size();
    let mon_pos = monitor.position();

    let _ = win.set_resizable(true);

    let (width_logical, height_logical, x, y) = if is_fullscreen_height {
        let w_log = 460.0;
        let h_log = mon_size.height as f64 / scale;
        let w_phys = w_log * scale;
        let pad_x = 12.0 * scale;
        let x_pos = (mon_pos.x as f64 + mon_size.width as f64 - w_phys - pad_x)
            .max(mon_pos.x as f64) as i32;
        let y_pos = mon_pos.y;
        (w_log, h_log, x_pos, y_pos)
    } else {
        let w_log = 360.0;
        let h_log = 520.0;
        let w_phys = w_log * scale;
        let h_phys = h_log * scale;
        let pad_x = 40.0 * scale;
        let pad_y = 60.0 * scale;
        let x_pos = (mon_pos.x as f64 + mon_size.width as f64 - w_phys - pad_x)
            .max(mon_pos.x as f64) as i32;
        let y_pos = (mon_pos.y as f64 + mon_size.height as f64 - h_phys - pad_y)
            .max(mon_pos.y as f64) as i32;
        (w_log, h_log, x_pos, y_pos)
    };

    let phys_w = (width_logical * scale).round() as u32;
    let phys_h = (height_logical * scale).round() as u32;

    win.set_size(tauri::Size::Physical(tauri::PhysicalSize {
        width: phys_w,
        height: phys_h,
    }))
    .map_err(|e| e.to_string())?;

    win.set_position(tauri::Position::Physical(tauri::PhysicalPosition { x, y }))
        .map_err(|e| e.to_string())?;

    IS_FULLSCREEN_HEIGHT.store(is_fullscreen_height, Ordering::SeqCst);

    Ok(FullscreenHeightStatus {
        is_fullscreen_height,
        width: width_logical,
        height: height_logical,
        screen_height: mon_size.height as f64 / scale,
    })
}

pub fn show_pet_window_internal(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("pet") {
        let _ = win.show();
        let _ = win.set_focus();

        let is_full = IS_FULLSCREEN_HEIGHT.load(Ordering::SeqCst);
        let _ = apply_window_bounds(&win, is_full);
    }
}

#[tauri::command]
pub async fn show_pet_window(app: tauri::AppHandle) {
    show_pet_window_internal(&app);
}

#[tauri::command]
pub async fn hide_pet_window(app: tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("pet") {
        let _ = win.hide();
    }
}

#[tauri::command]
pub async fn quit_app(app: tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("pet") {
        let _ = win.hide();
    }
    let _ = tokio::task::spawn_blocking(|| {
        crate::voice_server::stop_voice_server();
        crate::tts::stop_tracked_speech();
    })
    .await;
    app.exit(0);
}

#[tauri::command]
pub async fn set_fullscreen_height(
    app: tauri::AppHandle,
    enable: bool,
) -> Result<FullscreenHeightStatus, String> {
    if let Some(win) = app.get_webview_window("pet") {
        apply_window_bounds(&win, enable)
    } else {
        Err("Pet window not found".to_string())
    }
}

#[tauri::command]
pub async fn toggle_fullscreen_height(
    app: tauri::AppHandle,
) -> Result<FullscreenHeightStatus, String> {
    let current = IS_FULLSCREEN_HEIGHT.load(Ordering::SeqCst);
    set_fullscreen_height(app, !current).await
}

#[tauri::command]
pub fn get_fullscreen_height_status() -> bool {
    IS_FULLSCREEN_HEIGHT.load(Ordering::SeqCst)
}

#[derive(Clone, serde::Serialize)]
pub struct CursorRelative {
    /// Cursor position relative to the pet window's top-left, in logical (CSS) pixels.
    pub x: f64,
    pub y: f64,
    /// Pet window inner size in logical pixels.
    pub width: f64,
    pub height: f64,
}

/// Global desktop cursor position relative to the pet window.
/// Lets the 3D companion turn toward the cursor even when it is outside the window.
#[tauri::command]
pub fn get_cursor_relative(window: tauri::WebviewWindow) -> Result<CursorRelative, String> {
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let cursor = window.cursor_position().map_err(|e| e.to_string())?;
    let pos = window.inner_position().map_err(|e| e.to_string())?;
    let size = window.inner_size().map_err(|e| e.to_string())?;
    Ok(CursorRelative {
        x: (cursor.x - pos.x as f64) / scale,
        y: (cursor.y - pos.y as f64) / scale,
        width: size.width as f64 / scale,
        height: size.height as f64 / scale,
    })
}

#[tauri::command]
pub async fn start_idle_watcher(app: tauri::AppHandle, threshold_seconds: u64) {
    let last_pos = Arc::new(Mutex::new((0, 0)));
    let last_move = Arc::new(Mutex::new(Instant::now()));

    tauri::async_runtime::spawn({
        let last_pos = last_pos.clone();
        let last_move = last_move.clone();
        let app_handle = app.clone();

        async move {
            let device_state = DeviceState::new();
            let mut triggered = false;

            loop {
                tokio::time::sleep(Duration::from_millis(1000)).await;
                let mouse = device_state.get_mouse();
                let pos = (mouse.coords.0, mouse.coords.1);

                {
                    let mut lp = last_pos.lock().unwrap_or_else(|e| e.into_inner());
                    if *lp != pos {
                        *lp = pos;
                        *last_move.lock().unwrap_or_else(|e| e.into_inner()) = Instant::now();
                        triggered = false;
                    }
                }

                let idle = last_move
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .elapsed()
                    .as_secs();
                let _ = app_handle.emit("idle", IdleEvent { seconds: idle });

                if idle >= threshold_seconds && !triggered {
                    triggered = true;
                    show_pet_window_internal(&app_handle);
                    let _ = app_handle.emit("idle-trigger", IdleEvent { seconds: idle });
                }
            }
        }
    });
}
