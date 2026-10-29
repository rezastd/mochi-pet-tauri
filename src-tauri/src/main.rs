use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
    Manager, Emitter,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};
use device_query::{DeviceQuery, DeviceState};
use std::sync::{Arc, Mutex};
use std::time::{Instant, Duration};

#[derive(Clone, serde::Serialize)]
struct IdleEvent {
    seconds: u64,
}

fn show_pet_window_internal(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("pet") {
        let _ = win.show();
        let _ = win.set_focus();

        let monitor = win
            .current_monitor()
            .ok()
            .flatten()
            .or_else(|| win.primary_monitor().ok().flatten());

        if let Some(monitor) = monitor {
            let size = monitor.size();
            let scale = monitor.scale_factor();
            let win_w = 360.0 * scale;
            let win_h = 460.0 * scale;
            let pad_x = 40.0 * scale;
            let pad_y = 80.0 * scale;
            let pos = tauri::PhysicalPosition {
                x: (size.width as f64 - win_w - pad_x).max(0.0) as i32,
                y: (size.height as f64 - win_h - pad_y).max(0.0) as i32,
            };
            let _ = win.set_position(pos);
        } else {
            let _ = win.center();
        }
    }
}

#[tauri::command]
async fn show_pet_window(app: tauri::AppHandle) {
    show_pet_window_internal(&app);
}

#[tauri::command]
async fn hide_pet_window(app: tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("pet") {
        let _ = win.hide();
    }
}

#[tauri::command]
fn speak_macos_native(text: String, voice: Option<String>, _rate: Option<u32>) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let v_key = voice.unwrap_or_else(|| "Ana".to_string());
        let (edge_voice, rate_str, pitch_str, fallback_voice) = match v_key.as_str() {
            "Maisie" => ("en-GB-MaisieNeural", "+5%", "+8Hz", "Moira"),
            "Ava" => ("en-US-AvaNeural", "+8%", "+14Hz", "Samantha"),
            "Aria" => ("en-US-AriaNeural", "+8%", "+12Hz", "Karen"),
            "Jenny" => ("en-US-JennyNeural", "+5%", "+8Hz", "Tessa"),
            _ => ("en-US-AnaNeural", "+8%", "+10Hz", "Samantha"),
        };

        let _ = std::process::Command::new("killall").arg("afplay").output();
        let _ = std::process::Command::new("killall").arg("say").output();

        // Simple hash for caching MP3
        use std::hash::{Hash, Hasher};
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        edge_voice.hash(&mut hasher);
        text.hash(&mut hasher);
        let hash = hasher.finish();
        let mp3_path = format!("/tmp/mochi_tts_{:x}.mp3", hash);

        let text_clone = text.clone();
        let edge_v = edge_voice.to_string();
        let r_s = rate_str.to_string();
        let p_s = pitch_str.to_string();
        let fb_v = fallback_voice.to_string();

        std::thread::spawn(move || {
            let cached_ok = std::fs::metadata(&mp3_path).map(|m| m.len() > 256).unwrap_or(false);
            let mut synth_ok = cached_ok;

            if !cached_ok {
                let status = std::process::Command::new("/usr/bin/python3")
                    .arg("-m")
                    .arg("edge_tts")
                    .arg("--voice")
                    .arg(&edge_v)
                    .arg(format!("--rate={}", r_s))
                    .arg(format!("--pitch={}", p_s))
                    .arg("--text")
                    .arg(&text_clone)
                    .arg("--write-media")
                    .arg(&mp3_path)
                    .status();

                if let Ok(st) = status {
                    if st.success() {
                        synth_ok = std::fs::metadata(&mp3_path).map(|m| m.len() > 256).unwrap_or(false);
                    }
                }
            }

            if synth_ok {
                let _ = std::process::Command::new("afplay").arg(&mp3_path).status();
            } else {
                let _ = std::process::Command::new("say")
                    .arg("-v")
                    .arg(&fb_v)
                    .arg("-r")
                    .arg("195")
                    .arg(&text_clone)
                    .status();
            }
        });
    }
    Ok(())
}

#[tauri::command]
fn stop_macos_native() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("killall").arg("afplay").output();
        let _ = std::process::Command::new("killall").arg("say").output();
    }
    Ok(())
}

#[tauri::command]
fn get_macos_voices() -> Result<Vec<String>, String> {
    Ok(vec![
        "Ana".to_string(),
        "Maisie".to_string(),
        "Ava".to_string(),
        "Aria".to_string(),
        "Jenny".to_string(),
    ])
}

#[tauri::command]
async fn lm_studio_models(base_url: Option<String>) -> Result<String, String> {
    let url = format!("{}/models", base_url.unwrap_or_else(|| "http://localhost:1234/v1".to_string()));
    let output = std::process::Command::new("curl")
        .arg("-s")
        .arg("--max-time")
        .arg("4")
        .arg(&url)
        .output()
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err("Could not connect to LM Studio".to_string());
    }
    let body = String::from_utf8_lossy(&output.stdout).to_string();
    if body.trim().is_empty() {
        return Err("Empty response from LM Studio".to_string());
    }
    Ok(body)
}

#[tauri::command]
async fn lm_studio_chat(
    payload_json: String,
    base_url: Option<String>,
    api_key: Option<String>,
) -> Result<String, String> {
    let url = format!("{}/chat/completions", base_url.unwrap_or_else(|| "http://localhost:1234/v1".to_string()));
    let mut cmd = std::process::Command::new("curl");
    cmd.arg("-s")
        .arg("--max-time")
        .arg("20")
        .arg("-X")
        .arg("POST")
        .arg(&url)
        .arg("-H")
        .arg("Content-Type: application/json");

    if let Some(key) = api_key {
        let trimmed = key.trim();
        if !trimmed.is_empty() {
            cmd.arg("-H").arg(format!("Authorization: Bearer {}", trimmed));
        }
    }

    cmd.arg("-d").arg(&payload_json);

    let output = cmd.output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err("Failed to query model chat completions".to_string());
    }
    let body = String::from_utf8_lossy(&output.stdout).to_string();
    if body.trim().is_empty() {
        return Err("Empty response from model API".to_string());
    }
    Ok(body)
}

#[tauri::command]
async fn start_idle_watcher(app: tauri::AppHandle, threshold_seconds: u64) {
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

                let mut lp = last_pos.lock().unwrap();
                if *lp != pos {
                    *lp = pos;
                    *last_move.lock().unwrap() = Instant::now();
                    triggered = false;
                }

                let idle = last_move.lock().unwrap().elapsed().as_secs();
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

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let quit = MenuItem::with_id(app, "quit", "Quit Mochi", true, None::<&str>).unwrap();
            let show = MenuItem::with_id(app, "show", "Summon Mochi", true, None::<&str>).unwrap();
            let menu = Menu::with_items(app, &[&show, &quit]).unwrap();

            let tray_icon = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png")).ok();

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Mochi Pet 🍡")
                .show_menu_on_left_click(false)
                .icon_as_template(true)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "quit" => {
                        app.exit(0);
                    }
                    "show" => {
                        show_pet_window_internal(app);
                        let _ = app.emit("tray_summon", ());
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        show_pet_window_internal(app);
                        let _ = app.emit("tray_summon", ());
                    }
                });

            if let Some(icon) = tray_icon {
                tray_builder = tray_builder.icon(icon);
            }

            let _tray = tray_builder.build(app).unwrap();

            // Register global shortcut Cmd+Shift+P (or Ctrl+Shift+P)
            #[cfg(desktop)]
            {
                let app_handle = app.handle().clone();
                if let Ok(shortcut) = "CmdOrCtrl+Shift+P".parse::<Shortcut>() {
                    let _ = app.global_shortcut().on_shortcut(shortcut, move |_app, _shortcut, _event| {
                        show_pet_window_internal(&app_handle);
                        let _ = app_handle.emit("tray_summon", ());
                    });
                }
            }

            // Immediately show Mochi window on startup so it appears on screen
            let app_handle = app.handle().clone();
            show_pet_window_internal(&app_handle);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            show_pet_window,
            hide_pet_window,
            start_idle_watcher,
            speak_macos_native,
            stop_macos_native,
            get_macos_voices,
            lm_studio_models,
            lm_studio_chat
        ])
        .run(tauri::generate_context!())
        .expect("error running tauri app");
}
