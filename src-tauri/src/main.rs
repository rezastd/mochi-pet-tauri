#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod active_app;
mod clipboard;
mod cmd_util;
mod llm;
mod screen;
mod secure_store;
mod tray;
mod tts;
mod voice_server;
mod web;
mod window;

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            tray::setup_tray_and_shortcuts(app)?;
            voice_server::spawn_voice_server_watchdog(app.handle().clone());
            window::show_pet_window_internal(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            window::show_pet_window,
            window::hide_pet_window,
            window::quit_app,
            window::set_fullscreen_height,
            window::toggle_fullscreen_height,
            window::get_fullscreen_height_status,
            window::get_cursor_relative,
            window::start_idle_watcher,
            tts::speak_macos_native,
            tts::stop_macos_native,
            tts::get_macos_voices,
            llm::lm_studio_models,
            llm::lm_studio_chat,
            web::web_search,
            web::web_fetch,
            screen::capture_screen,
            active_app::get_active_app,
            clipboard::read_clipboard,
            clipboard::write_clipboard,
            secure_store::get_secure_keys,
            secure_store::set_secure_keys,
            voice_server::get_voice_server_status,
            voice_server::restart_voice_server
        ])
        .build(tauri::generate_context!())
        .expect("error building tauri app");

    app.run(|_app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            voice_server::stop_voice_server();
            tts::stop_tracked_speech();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_html_cleaning() {
        let html = "<html><head><title>Test Page</title><script>var x = 1;</script></head><body><h1>Hello &amp; Welcome!</h1><p>This is a paragraph &quot;with quotes&quot;.</p></body></html>";
        let (title, text) = web::html_to_clean_text(html, 100);
        assert_eq!(title, "Test Page");
        assert!(text.contains("Hello & Welcome!"));
        assert!(text.contains("with quotes"));
        assert!(!text.contains("var x"));
    }

    #[test]
    fn test_decode_bing_url() {
        let raw = "https://www.bing.com/ck/a?!&&p=123&u=a1aHR0cHM6Ly9leGFtcGxlLmNvbQ&ntb=1";
        let decoded = web::decode_bing_url(raw);
        assert_eq!(decoded, "https://example.com");
    }

    #[tokio::test]
    async fn test_live_search() {
        let res = web::web_search("Rust programming language".to_string(), Some(3), None, None).await;
        assert!(res.is_ok());
        let val = res.unwrap();
        assert!(!val.results.is_empty());
    }

    #[tokio::test]
    async fn test_live_fetch() {
        let res = web::web_fetch("https://example.com".to_string(), Some(500)).await;
        assert!(res.is_ok());
        let val = res.unwrap();
        assert_eq!(val.title, "Example Domain");
        assert!(val.content.contains("Example Domain"));
    }

    #[tokio::test]
    async fn test_web_fetch_security_rejects_file_protocol() {
        let res = web::web_fetch("file:///etc/hosts".to_string(), Some(500)).await;
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Only http and https"));
    }

    #[tokio::test]
    async fn test_web_fetch_security_rejects_loopback() {
        let res = web::web_fetch("http://localhost:8080/secret".to_string(), Some(500)).await;
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("local host"));
    }

    #[tokio::test]
    async fn test_lm_studio_models_rejects_invalid_scheme() {
        let res = llm::lm_studio_models(Some("file:///etc/models".to_string())).await;
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Only http and https"));
    }

    #[tokio::test]
    async fn test_get_active_app() {
        let res = active_app::get_active_app().await;
        assert!(res.is_ok());
        let info = res.unwrap();
        assert!(!info.app_name.is_empty());
    }

    #[tokio::test]
    async fn test_clipboard_read_write() {
        let test_payload = "mochi_test_clipboard_12345".to_string();
        let write_res = clipboard::write_clipboard(test_payload.clone()).await;
        assert!(write_res.is_ok());
        let read_res = clipboard::read_clipboard().await;
        assert!(read_res.is_ok());
        let content = read_res.unwrap();
        assert_eq!(content.text.trim(), test_payload);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn test_win_screen_capture_encode_and_resize() {
        let width = 1920u32;
        let height = 1080u32;
        let mut bgra = Vec::with_capacity((width * height * 4) as usize);
        for y in 0..height {
            for x in 0..width {
                bgra.push(((x + y) % 256) as u8);
                bgra.push((y % 256) as u8);
                bgra.push((x % 256) as u8);
                bgra.push(255);
            }
        }
        let jpeg = screen::win_screen_capture::encode_bgra_to_jpeg(width, height, &bgra)
            .expect("JPEG encoding should succeed");
        assert!(jpeg.starts_with(&[0xFF, 0xD8, 0xFF]));
        let decoded = image::load_from_memory(&jpeg).expect("Encoded JPEG should decode");
        assert_eq!(decoded.width(), 1280);
        assert_eq!(decoded.height(), 720);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn test_secure_store_roundtrip() {
        let encrypted =
            secure_store::dpapi::protect(b"sk-test-secret-1234").expect("DPAPI protect");
        let decrypted = secure_store::dpapi::unprotect(&encrypted).expect("DPAPI unprotect");
        assert_eq!(decrypted, b"sk-test-secret-1234");

        let tmp_vault = std::env::temp_dir()
            .join("mochi_pet_test_vault")
            .join(format!("vault_{}.json", std::process::id()));
        secure_store::set_key_in_vault(&tmp_vault, "llm_api_key", "sk-mochi-vault-test")
            .expect("set_key_in_vault");
        let loaded = secure_store::get_key_from_vault(&tmp_vault, "llm_api_key")
            .expect("get_key_from_vault");
        assert_eq!(loaded, "sk-mochi-vault-test");

        let raw_json = std::fs::read_to_string(&tmp_vault).expect("vault file readable");
        assert!(
            !raw_json.contains("sk-mochi-vault-test"),
            "secret must not be stored in plaintext"
        );

        secure_store::set_key_in_vault(&tmp_vault, "llm_api_key", "").expect("delete key");
        let after_del = secure_store::get_key_from_vault(&tmp_vault, "llm_api_key")
            .expect("get_key_from_vault after delete");
        assert_eq!(after_del, "");
        let _ = std::fs::remove_file(&tmp_vault);
    }

    #[cfg(target_os = "windows")]
    #[ignore = "Requires an active interactive desktop display surface"]
    #[tokio::test]
    async fn test_capture_screen_windows() {
        let res = screen::capture_screen(Some(false)).await;
        assert!(res.is_ok(), "capture_screen failed: {:?}", res.err());
        let val = res.unwrap();
        assert!(val.starts_with("data:image/jpeg;base64,"));
        assert!(val.len() > 1000, "captured image unexpectedly small: {}", val.len());
    }
}
