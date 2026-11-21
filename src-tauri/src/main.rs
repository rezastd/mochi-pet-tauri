#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
    Manager, Emitter,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};
use device_query::{DeviceQuery, DeviceState};
use std::sync::{Arc, Mutex};
use std::time::{Instant, Duration};

fn new_hidden_command(program: &str) -> std::process::Command {
    let mut cmd = std::process::Command::new(program);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

#[derive(Clone, serde::Serialize)]
struct IdleEvent {
    seconds: u64,
}

static IS_FULLSCREEN_HEIGHT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[derive(Clone, serde::Serialize, serde::Deserialize)]
pub struct FullscreenHeightStatus {
    pub is_fullscreen_height: bool,
    pub width: f64,
    pub height: f64,
    pub screen_height: f64,
}

fn apply_window_bounds(win: &tauri::WebviewWindow, is_fullscreen_height: bool) -> Result<FullscreenHeightStatus, String> {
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
        let x_pos = (mon_pos.x as f64 + mon_size.width as f64 - w_phys - pad_x).max(mon_pos.x as f64) as i32;
        let y_pos = mon_pos.y;
        (w_log, h_log, x_pos, y_pos)
    } else {
        let w_log = 360.0;
        let h_log = 520.0;
        let w_phys = w_log * scale;
        let h_phys = h_log * scale;
        let pad_x = 40.0 * scale;
        let pad_y = 60.0 * scale;
        let x_pos = (mon_pos.x as f64 + mon_size.width as f64 - w_phys - pad_x).max(mon_pos.x as f64) as i32;
        let y_pos = (mon_pos.y as f64 + mon_size.height as f64 - h_phys - pad_y).max(mon_pos.y as f64) as i32;
        (w_log, h_log, x_pos, y_pos)
    };

    let phys_w = (width_logical * scale).round() as u32;
    let phys_h = (height_logical * scale).round() as u32;

    win.set_size(tauri::Size::Physical(tauri::PhysicalSize {
        width: phys_w,
        height: phys_h,
    })).map_err(|e| e.to_string())?;

    win.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
        x,
        y,
    })).map_err(|e| e.to_string())?;

    IS_FULLSCREEN_HEIGHT.store(is_fullscreen_height, std::sync::atomic::Ordering::SeqCst);

    Ok(FullscreenHeightStatus {
        is_fullscreen_height,
        width: width_logical,
        height: height_logical,
        screen_height: mon_size.height as f64 / scale,
    })
}

fn show_pet_window_internal(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("pet") {
        let _ = win.show();
        let _ = win.set_focus();

        let is_full = IS_FULLSCREEN_HEIGHT.load(std::sync::atomic::Ordering::SeqCst);
        let _ = apply_window_bounds(&win, is_full);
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
async fn set_fullscreen_height(app: tauri::AppHandle, enable: bool) -> Result<FullscreenHeightStatus, String> {
    if let Some(win) = app.get_webview_window("pet") {
        apply_window_bounds(&win, enable)
    } else {
        Err("Pet window not found".to_string())
    }
}

#[tauri::command]
async fn toggle_fullscreen_height(app: tauri::AppHandle) -> Result<FullscreenHeightStatus, String> {
    let current = IS_FULLSCREEN_HEIGHT.load(std::sync::atomic::Ordering::SeqCst);
    set_fullscreen_height(app, !current).await
}

#[tauri::command]
fn get_fullscreen_height_status() -> bool {
    IS_FULLSCREEN_HEIGHT.load(std::sync::atomic::Ordering::SeqCst)
}

#[derive(Clone, serde::Serialize)]
struct CursorRelative {
    /// Cursor position relative to the pet window's top-left, in logical (CSS) pixels.
    x: f64,
    y: f64,
    /// Pet window inner size in logical pixels.
    width: f64,
    height: f64,
}

/// Global desktop cursor position relative to the pet window.
/// Lets the 3D companion turn toward the cursor even when it is outside the window.
#[tauri::command]
fn get_cursor_relative(window: tauri::WebviewWindow) -> Result<CursorRelative, String> {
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

static ACTIVE_SPEECH_CHILDREN: Mutex<Vec<std::process::Child>> = Mutex::new(Vec::new());

fn stop_tracked_speech() {
    if let Ok(mut lock) = ACTIVE_SPEECH_CHILDREN.lock() {
        for child in lock.iter_mut() {
            let _ = child.kill();
        }
        lock.clear();
    }
}

fn register_speech_child(child: std::process::Child) {
    if let Ok(mut lock) = ACTIVE_SPEECH_CHILDREN.lock() {
        lock.retain_mut(|c| c.try_wait().map(|status| status.is_none()).unwrap_or(false));
        lock.push(child);
    }
}

#[cfg(target_os = "macos")]
fn get_app_temp_dir() -> std::path::PathBuf {
    let dir = std::env::temp_dir().join("mochi_pet");
    let _ = std::fs::create_dir_all(&dir);
    dir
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

        stop_tracked_speech();

        // Simple hash for caching MP3 in secure app temp directory
        use std::hash::{Hash, Hasher};
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        edge_voice.hash(&mut hasher);
        text.hash(&mut hasher);
        let hash = hasher.finish();
        let mp3_path = get_app_temp_dir().join(format!("tts_{:x}.mp3", hash));
        let mp3_str = mp3_path.to_string_lossy().to_string();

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
                    .arg(&mp3_str)
                    .status();

                if let Ok(st) = status {
                    if st.success() {
                        synth_ok = std::fs::metadata(&mp3_path).map(|m| m.len() > 256).unwrap_or(false);
                    }
                }
            }

            if synth_ok {
                if let Ok(child) = std::process::Command::new("afplay").arg(&mp3_str).spawn() {
                    register_speech_child(child);
                }
            } else if let Ok(child) = std::process::Command::new("say")
                .arg("-v")
                .arg(&fb_v)
                .arg("-r")
                .arg("195")
                .arg(&text_clone)
                .spawn()
            {
                register_speech_child(child);
            }
        });
    }
    #[cfg(target_os = "windows")]
    {
        let v_key = voice.unwrap_or_else(|| "Ana".to_string());
        let sapi_rate = match v_key.as_str() {
            "Aria" => "2",
            "Maisie" | "Ava" | "Jenny" | "Ana" => "1",
            _ => "1",
        };

        stop_tracked_speech();

        let ps_script = concat!(
            "Add-Type -AssemblyName System.Speech; ",
            "$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer; ",
            "$v = $synth.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -like 'en*' -and ($_.VoiceInfo.Name -like '*Zira*' -or $_.VoiceInfo.Gender -eq 'Female') } | Select-Object -First 1; ",
            "if ($v) { $synth.SelectVoice($v.VoiceInfo.Name) }; ",
            "$synth.Rate = [int]$env:MOCHI_TTS_RATE; ",
            "$synth.Speak($env:MOCHI_TTS_TEXT); ",
            "$synth.Dispose()"
        );

        let mut cmd = new_hidden_command("powershell");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", ps_script])
            .env("MOCHI_TTS_TEXT", &text)
            .env("MOCHI_TTS_RATE", sapi_rate);

        let child = cmd.spawn().map_err(|e| format!("Failed to start Windows TTS: {}", e))?;
        register_speech_child(child);
    }
    Ok(())
}

#[tauri::command]
fn stop_macos_native() -> Result<(), String> {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        stop_tracked_speech();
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
    let raw_base = base_url.unwrap_or_else(|| "http://localhost:1234/v1".to_string());
    let parsed = url::Url::parse(&raw_base).map_err(|e| format!("Invalid base URL: {}", e))?;
    let scheme = parsed.scheme().to_lowercase();
    if scheme != "http" && scheme != "https" {
        return Err("Only http and https URLs are permitted".to_string());
    }
    let url = format!("{}/models", raw_base.trim_end_matches('/'));

    tokio::task::spawn_blocking(move || {
        let output = new_hidden_command("curl")
            .arg("-s")
            .arg("--proto")
            .arg("=http,https")
            .arg("--max-time")
            .arg("4")
            .arg("--")
            .arg(&url)
            .output()
            .map_err(|e| e.to_string())?;
        if !output.status.success() {
            return Err("Could not connect to model server".to_string());
        }
        let body = String::from_utf8_lossy(&output.stdout).to_string();
        if body.trim().is_empty() {
            return Err("Empty response from model server".to_string());
        }
        Ok(body)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn lm_studio_chat(
    payload_json: String,
    base_url: Option<String>,
    api_key: Option<String>,
) -> Result<String, String> {
    let raw_base = base_url.unwrap_or_else(|| "http://localhost:1234/v1".to_string());
    let parsed = url::Url::parse(&raw_base).map_err(|e| format!("Invalid base URL: {}", e))?;
    let scheme = parsed.scheme().to_lowercase();
    if scheme != "http" && scheme != "https" {
        return Err("Only http and https URLs are permitted".to_string());
    }
    let url = format!("{}/chat/completions", raw_base.trim_end_matches('/'));

    let clean_key = api_key.map(|k| k.chars().filter(|c| !c.is_control()).collect::<String>());

    tokio::task::spawn_blocking(move || {
        use std::io::Write;
        use std::process::Stdio;

        let mut cmd = new_hidden_command("curl");
        cmd.arg("-s")
            .arg("--proto")
            .arg("=http,https")
            .arg("--max-time")
            .arg("90")
            .arg("-X")
            .arg("POST")
            .arg("-H")
            .arg("Content-Type: application/json");

        if let Some(key) = clean_key {
            let trimmed = key.trim();
            if !trimmed.is_empty() {
                cmd.arg("-H").arg(format!("Authorization: Bearer {}", trimmed));
            }
        }

        // Pipe payload via stdin to prevent ARG_MAX (os error 7: Argument list too long)
        // when payload contains large base64 multimodal vision attachments.
        cmd.arg("--data-binary").arg("@-");
        cmd.arg("--").arg(&url);
        cmd.stdin(Stdio::piped());
        cmd.stdout(Stdio::piped());
        cmd.stderr(Stdio::piped());

        let mut child = cmd.spawn().map_err(|e| format!("Failed to spawn curl: {}", e))?;

        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(payload_json.as_bytes())
                .map_err(|e| format!("Failed to write payload to curl stdin: {}", e))?;
        }

        let output = child.wait_with_output().map_err(|e| e.to_string())?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!(
                "Model API query failed (exit code {:?}): {}",
                output.status.code(),
                stderr
            ));
        }
        let body = String::from_utf8_lossy(&output.stdout).to_string();
        if body.trim().is_empty() {
            return Err("Empty response from model API".to_string());
        }
        Ok(body)
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------------------
// Web Search & Web Fetch (Internet Access for Mochi Companion)
// ---------------------------------------------------------------------------

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct SearchResultItem {
    pub title: String,
    pub url: String,
    pub snippet: String,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct SearchResponse {
    pub query: String,
    pub results: Vec<SearchResultItem>,
    pub source: String,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct WebFetchResult {
    pub url: String,
    pub title: String,
    pub content: String,
    pub length: usize,
    pub status: u16,
}

fn decode_html_entities(input: &str) -> String {
    let mut s = input
        .replace("&quot;", "\"")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&apos;", "'")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ")
        .replace("&ndash;", "–")
        .replace("&mdash;", "—")
        .replace("&hellip;", "…");

    let re_num = regex::Regex::new(r"&#(\d+);").unwrap();
    s = re_num
        .replace_all(&s, |caps: &regex::Captures| {
            if let Ok(code) = caps[1].parse::<u32>() {
                if let Some(ch) = char::from_u32(code) {
                    return ch.to_string();
                }
            }
            caps[0].to_string()
        })
        .to_string();

    let re_hex = regex::Regex::new(r"(?i)&#x([0-9a-f]+);").unwrap();
    s = re_hex
        .replace_all(&s, |caps: &regex::Captures| {
            if let Ok(code) = u32::from_str_radix(&caps[1], 16) {
                if let Some(ch) = char::from_u32(code) {
                    return ch.to_string();
                }
            }
            caps[0].to_string()
        })
        .to_string();

    s
}

fn html_to_clean_text(html: &str, max_chars: usize) -> (String, String) {
    let re_title = regex::Regex::new(r"(?is)<title[^>]*>(.*?)</title>").unwrap();
    let title = if let Some(cap) = re_title.captures(html) {
        decode_html_entities(&cap[1]).trim().to_string()
    } else {
        "".to_string()
    };

    let re_remove = regex::Regex::new(r"(?is)<(script|style|noscript|svg|header|footer|nav|aside)[^>]*>[\s\S]*?</(script|style|noscript|svg|header|footer|nav|aside)>").unwrap();
    let no_scripts = re_remove.replace_all(html, " ");

    let re_blocks = regex::Regex::new(r"(?i)<(br|p|div|h[1-6]|li|tr)[^>]*>").unwrap();
    let with_breaks = re_blocks.replace_all(&no_scripts, "\n");

    let re_tags = regex::Regex::new(r"<[^>]+>").unwrap();
    let no_tags = re_tags.replace_all(&with_breaks, " ");

    let decoded = decode_html_entities(&no_tags);

    let re_spaces = regex::Regex::new(r"[ \t]+").unwrap();
    let s1 = re_spaces.replace_all(&decoded, " ");
    let re_newlines = regex::Regex::new(r"\n\s*\n+").unwrap();
    let mut clean_text = re_newlines.replace_all(&s1, "\n").trim().to_string();

    if clean_text.chars().count() > max_chars {
        let truncated: String = clean_text.chars().take(max_chars).collect();
        clean_text = format!("{}... [content truncated]", truncated);
    }

    (title, clean_text)
}

fn decode_bing_url(raw_url: &str) -> String {
    if let Ok(parsed) = url::Url::parse(raw_url) {
        for (k, v) in parsed.query_pairs() {
            if k == "u" && v.starts_with("a1") {
                let b64_str = &v[2..];
                use base64::Engine;
                let engine = base64::engine::general_purpose::URL_SAFE;
                let mut padded = b64_str.to_string();
                while padded.len() % 4 != 0 {
                    padded.push('=');
                }
                if let Ok(decoded_bytes) = engine.decode(&padded) {
                    if let Ok(decoded_str) = String::from_utf8(decoded_bytes) {
                        return decoded_str;
                    }
                }
            }
        }
    }
    raw_url.to_string()
}

fn is_result_relevant(query: &str, title: &str, snippet: &str) -> bool {
    let q_lower = query.to_lowercase();
    let text = format!("{} {}", title, snippet).to_lowercase();

    let stop_words: std::collections::HashSet<&str> = [
        "the", "a", "an", "is", "are", "was", "were", "in", "on", "at", "for", "to", "of",
        "and", "or", "from", "with", "by", "what", "where", "who", "when", "how", "find",
        "search", "me", "some", "can", "you", "please", "help", "about", "di", "yang",
        "dan", "ke", "dari", "ini", "itu", "ada", "untuk", "pada", "adalah"
    ].iter().cloned().collect();

    let tokens: Vec<&str> = q_lower
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| t.len() >= 3 && !stop_words.contains(t))
        .collect();

    if tokens.is_empty() {
        return true;
    }

    tokens.iter().any(|&token| text.contains(token))
}

fn search_bing_html(query: &str, max_results: usize) -> Result<Vec<SearchResultItem>, String> {
    let encoded_query = url::form_urlencoded::byte_serialize(query.as_bytes()).collect::<String>();
    let url = format!("https://www.bing.com/search?q={}&setlang=en", encoded_query);

    let output = new_hidden_command("curl")
        .arg("-s")
        .arg("-L")
        .arg("--proto")
        .arg("=http,https")
        .arg("--max-time")
        .arg("10")
        .arg("-A")
        .arg("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36")
        .arg("-H")
        .arg("Accept-Language: en-US,en;q=0.9")
        .arg("--")
        .arg(&url)
        .output()
        .map_err(|e| e.to_string())?;

    if !output.status.success() {
        return Err("Curl request to search engine failed".to_string());
    }

    let body = String::from_utf8_lossy(&output.stdout).to_string();

    let re_algo = regex::Regex::new(r"(?is)<li class=\x22b_algo\x22[^>]*>(.*?)</li>").unwrap();
    let re_h2 = regex::Regex::new(r#"(?is)<h2><a[^>]+href="([^"]+)"[^>]*>(.*?)</a></h2>"#).unwrap();
    let re_caption = regex::Regex::new(r#"(?is)<div class="b_caption"><p[^>]*>(.*?)</p>"#).unwrap();
    let re_strip = regex::Regex::new(r"<[^>]+>").unwrap();

    let mut results = Vec::new();
    for cap in re_algo.captures_iter(&body) {
        if results.len() >= max_results {
            break;
        }
        let block = &cap[1];
        if let Some(h2_cap) = re_h2.captures(block) {
            let raw_link = &h2_cap[1];
            let unescaped_link = decode_html_entities(raw_link);
            let clean_link = decode_bing_url(&unescaped_link);
            let raw_title = &h2_cap[2];
            let clean_title = decode_html_entities(&re_strip.replace_all(raw_title, ""));

            let clean_snippet = if let Some(cap_c) = re_caption.captures(block) {
                decode_html_entities(&re_strip.replace_all(&cap_c[1], ""))
            } else {
                "".to_string()
            };

            let t_trim = clean_title.trim();
            if !t_trim.is_empty() && is_result_relevant(query, t_trim, &clean_snippet) {
                results.push(SearchResultItem {
                    title: t_trim.to_string(),
                    url: clean_link,
                    snippet: clean_snippet.trim().to_string(),
                });
            }
        }
    }

    Ok(results)
}

fn search_google_news(query: &str, max_results: usize) -> Vec<SearchResultItem> {
    let re_clean = regex::Regex::new(r"(?i)^(?:find|search|look up|show me|tell me|can you find)\s+").unwrap();
    let clean_q = re_clean.replace(query.trim(), "").to_string();

    let mut queries_to_try = vec![clean_q.clone()];
    let re_adj = regex::Regex::new(r"(?i)\b(fancy|best|top|recommended|good)\b").unwrap();
    let alt = re_adj.replace_all(&clean_q, "").to_string();
    let re_spaces = regex::Regex::new(r"\s+").unwrap();
    let alt_clean = re_spaces.replace_all(&alt, " ").trim().to_string();
    if !alt_clean.is_empty() && !alt_clean.eq_ignore_ascii_case(&clean_q) {
        queries_to_try.push(alt_clean);
    }

    let re_item = regex::Regex::new(r"(?is)<item>([\s\S]*?)</item>").unwrap();
    let re_title = regex::Regex::new(r"(?is)<title>([\s\S]*?)</title>").unwrap();
    let re_link = regex::Regex::new(r"(?is)<link>([\s\S]*?)</link>").unwrap();
    let re_pubdate = regex::Regex::new(r"(?is)<pubDate>([\s\S]*?)</pubDate>").unwrap();
    let re_desc = regex::Regex::new(r"(?is)<description>([\s\S]*?)</description>").unwrap();
    let re_strip = regex::Regex::new(r"<[^>]+>").unwrap();

    let mut results = Vec::new();
    let mut seen_titles = std::collections::HashSet::new();

    for q_try in queries_to_try {
        let locales = [("en-US", "US", "US:en"), ("id", "ID", "ID:id")];
        for (hl, gl, ceid) in locales {
            let encoded = url::form_urlencoded::byte_serialize(q_try.as_bytes()).collect::<String>();
            let url = format!(
                "https://news.google.com/rss/search?q={}&hl={}&gl={}&ceid={}",
                encoded, hl, gl, ceid
            );

            let output = new_hidden_command("curl")
                .arg("-s")
                .arg("-L")
                .arg("--proto")
                .arg("=http,https")
                .arg("--max-time")
                .arg("5")
                .arg("-A")
                .arg("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36")
                .arg("--")
                .arg(&url)
                .output();

            if let Ok(out) = output {
                if out.status.success() {
                    let xml = String::from_utf8_lossy(&out.stdout).to_string();
                    for cap in re_item.captures_iter(&xml) {
                        let block = &cap[1];
                        let title_raw = re_title.captures(block).and_then(|c| c.get(1)).map(|m| m.as_str().trim()).unwrap_or("");
                        let link_raw = re_link.captures(block).and_then(|c| c.get(1)).map(|m| m.as_str().trim()).unwrap_or("");
                        let date_raw = re_pubdate.captures(block).and_then(|c| c.get(1)).map(|m| m.as_str().trim()).unwrap_or("");
                        let desc_raw = re_desc.captures(block).and_then(|c| c.get(1)).map(|m| m.as_str().trim()).unwrap_or("");

                        let title = decode_html_entities(title_raw);
                        let title_clean = re_strip.replace_all(&title, "").trim().to_string();

                        if !title_clean.is_empty() && seen_titles.insert(title_clean.clone()) {
                            let desc_decoded = decode_html_entities(desc_raw);
                            let desc_clean = re_strip.replace_all(&desc_decoded, " ");
                            let desc_final = re_spaces.replace_all(&desc_clean, " ").trim().to_string();

                            let snippet = if !date_raw.is_empty() {
                                format!("{} ({})", desc_final, date_raw)
                            } else {
                                desc_final
                            };

                            let truncated_snip = if snippet.chars().count() > 250 {
                                snippet.chars().take(250).collect::<String>() + "..."
                            } else {
                                snippet
                            };

                            results.push(SearchResultItem {
                                title: title_clean,
                                url: link_raw.to_string(),
                                snippet: truncated_snip,
                            });

                            if results.len() >= max_results {
                                break;
                            }
                        }
                    }
                }
            }

            if results.len() >= max_results {
                break;
            }
        }

        if results.len() >= max_results {
            break;
        }
    }

    results
}

fn search_osm_places(query: &str, max_results: usize) -> Vec<SearchResultItem> {
    let re_clean = regex::Regex::new(r"(?i)^(?:find|search|recommend|look up)\s+").unwrap();
    let s1 = re_clean.replace(query.trim(), "").to_string();
    let re_adj = regex::Regex::new(r"(?i)\b(fancy|best|top|fine dining)\b").unwrap();
    let s2 = re_adj.replace_all(&s1, "").to_string();
    let re_spaces = regex::Regex::new(r"\s+").unwrap();
    let clean = re_spaces.replace_all(&s2, " ").trim().to_string();

    if clean.is_empty() {
        return vec![];
    }

    let encoded = url::form_urlencoded::byte_serialize(clean.as_bytes()).collect::<String>();
    let url = format!(
        "https://nominatim.openstreetmap.org/search?q={}&format=json&limit={}",
        encoded, max_results
    );

    let output = new_hidden_command("curl")
        .arg("-s")
        .arg("-L")
        .arg("--proto")
        .arg("=http,https")
        .arg("--max-time")
        .arg("5")
        .arg("-A")
        .arg("MochiDesktopCompanion/1.0")
        .arg("--")
        .arg(&url)
        .output();

    let mut results = Vec::new();
    if let Ok(out) = output {
        if out.status.success() {
            if let Ok(val) = serde_json::from_slice::<serde_json::Value>(&out.stdout) {
                if let Some(items) = val.as_array() {
                    for it in items {
                        let dname = it.get("display_name").and_then(|v| v.as_str()).unwrap_or("");
                        let name = it.get("name").and_then(|v| v.as_str()).unwrap_or("");
                        let t = it.get("type").and_then(|v| v.as_str()).unwrap_or("place");
                        let lat = it.get("lat").and_then(|v| v.as_str()).unwrap_or("");
                        let lon = it.get("lon").and_then(|v| v.as_str()).unwrap_or("");
                        let title = if !name.is_empty() {
                            format!("{} ({})", name, t)
                        } else {
                            format!("{} ({})", clean, t)
                        };
                        let map_url = format!("https://www.openstreetmap.org/?mlat={}&mlon={}", lat, lon);
                        results.push(SearchResultItem {
                            title,
                            url: map_url,
                            snippet: format!("Venue / Location: {}", dname),
                        });
                        if results.len() >= max_results {
                            break;
                        }
                    }
                }
            }
        }
    }
    results
}

fn search_wikipedia_fulltext(query: &str, max_results: usize) -> Vec<SearchResultItem> {
    let encoded = url::form_urlencoded::byte_serialize(query.as_bytes()).collect::<String>();
    let url = format!(
        "https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch={}&utf8=&format=json&srlimit={}",
        encoded, max_results
    );

    let output = new_hidden_command("curl")
        .arg("-s")
        .arg("-L")
        .arg("--proto")
        .arg("=http,https")
        .arg("--max-time")
        .arg("6")
        .arg("-A")
        .arg("MochiDesktopCompanion/1.0")
        .arg("--")
        .arg(&url)
        .output();

    let re_strip = regex::Regex::new(r"<[^>]+>").unwrap();
    let mut results = Vec::new();

    if let Ok(out) = output {
        if out.status.success() {
            if let Ok(val) = serde_json::from_slice::<serde_json::Value>(&out.stdout) {
                if let Some(hits) = val.pointer("/query/search").and_then(|v| v.as_array()) {
                    for hit in hits {
                        let t = hit.get("title").and_then(|v| v.as_str()).unwrap_or("");
                        let s_raw = hit.get("snippet").and_then(|v| v.as_str()).unwrap_or("");
                        let s_dec = decode_html_entities(s_raw);
                        let s_clean = re_strip.replace_all(&s_dec, "").trim().to_string();

                        if !t.is_empty() {
                            let slug = t.replace(' ', "_");
                            let wiki_url = format!(
                                "https://en.wikipedia.org/wiki/{}",
                                url::form_urlencoded::byte_serialize(slug.as_bytes()).collect::<String>()
                            );
                            results.push(SearchResultItem {
                                title: t.to_string(),
                                url: wiki_url,
                                snippet: s_clean,
                            });
                        }
                    }
                }
            }
        }
    }

    if results.is_empty() {
        return search_wikipedia(query, max_results);
    }

    results
}

fn check_weather(city: &str) -> Option<SearchResultItem> {
    let clean_city = city.trim();
    if clean_city.is_empty() {
        return None;
    }
    let encoded = url::form_urlencoded::byte_serialize(clean_city.as_bytes()).collect::<String>();
    let url = format!("https://wttr.in/{}?format=%l:+%C+%t+(Humidity:+%h,+Wind:+%w)", encoded);
    let output = new_hidden_command("curl")
        .arg("-s")
        .arg("-L")
        .arg("--proto")
        .arg("=http,https")
        .arg("--max-time")
        .arg("5")
        .arg("--")
        .arg(&url)
        .output()
        .ok()?;
    if output.status.success() {
        let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if !text.is_empty() && !text.contains("Unknown location") && !text.contains("<html>") {
            return Some(SearchResultItem {
                title: format!("Live Weather for {}", clean_city),
                url: format!("https://wttr.in/{}", encoded),
                snippet: text,
            });
        }
    }
    None
}

fn search_wikipedia(query: &str, max_results: usize) -> Vec<SearchResultItem> {
    let encoded = url::form_urlencoded::byte_serialize(query.as_bytes()).collect::<String>();
    let url = format!(
        "https://en.wikipedia.org/w/api.php?action=opensearch&search={}&limit={}&namespace=0&format=json",
        encoded, max_results
    );
    let output = new_hidden_command("curl")
        .arg("-s")
        .arg("-L")
        .arg("--proto")
        .arg("=http,https")
        .arg("--max-time")
        .arg("6")
        .arg("-A")
        .arg("MochiDesktopCompanion/1.0")
        .arg("--")
        .arg(&url)
        .output();

    let mut results = Vec::new();
    if let Ok(out) = output {
        if out.status.success() {
            if let Ok(json_val) = serde_json::from_slice::<serde_json::Value>(&out.stdout) {
                if let Some(arr) = json_val.as_array() {
                    let titles = arr.get(1).and_then(|v| v.as_array());
                    let snippets = arr.get(2).and_then(|v| v.as_array());
                    let links = arr.get(3).and_then(|v| v.as_array());
                    if let (Some(t_arr), Some(s_arr), Some(l_arr)) = (titles, snippets, links) {
                        for i in 0..t_arr.len() {
                            let t = t_arr.get(i).and_then(|v| v.as_str()).unwrap_or("");
                            let s = s_arr.get(i).and_then(|v| v.as_str()).unwrap_or("");
                            let l = l_arr.get(i).and_then(|v| v.as_str()).unwrap_or("");
                            if !t.is_empty() && !l.is_empty() {
                                results.push(SearchResultItem {
                                    title: t.to_string(),
                                    url: l.to_string(),
                                    snippet: s.to_string(),
                                });
                            }
                        }
                    }
                }
            }
        }
    }
    results
}

fn search_tavily(api_key: &str, query: &str, max_results: usize) -> Result<Vec<SearchResultItem>, String> {
    let clean_key: String = api_key.chars().filter(|c| !c.is_control()).collect();
    let payload = serde_json::json!({
        "query": query,
        "max_results": max_results,
        "search_depth": "basic",
        "include_answer": true
    });
    let payload_str = payload.to_string();

    let output = new_hidden_command("curl")
        .arg("-s")
        .arg("-X")
        .arg("POST")
        .arg("--proto")
        .arg("=http,https")
        .arg("-H")
        .arg("Content-Type: application/json")
        .arg("-H")
        .arg(format!("Authorization: Bearer {}", clean_key.trim()))
        .arg("-d")
        .arg(&payload_str)
        .arg("--")
        .arg("https://api.tavily.com/search")
        .output()
        .map_err(|e| e.to_string())?;

    if !output.status.success() {
        return Err("Tavily request failed".to_string());
    }
    let val: serde_json::Value = serde_json::from_slice(&output.stdout).map_err(|e| e.to_string())?;
    let mut results = Vec::new();
    if let Some(items) = val.get("results").and_then(|r| r.as_array()) {
        for it in items {
            let t = it.get("title").and_then(|v| v.as_str()).unwrap_or("");
            let u = it.get("url").and_then(|v| v.as_str()).unwrap_or("");
            let s = it.get("content").and_then(|v| v.as_str()).unwrap_or("");
            results.push(SearchResultItem {
                title: t.to_string(),
                url: u.to_string(),
                snippet: s.to_string(),
            });
        }
    }
    Ok(results)
}

fn perform_web_search_sync(
    query: String,
    max_results: Option<usize>,
    engine: Option<String>,
    api_key: Option<String>,
) -> Result<SearchResponse, String> {
    let limit = max_results.unwrap_or(5);
    let q_clean = query.trim();
    if q_clean.is_empty() {
        return Ok(SearchResponse {
            query: query.clone(),
            results: vec![],
            source: "none".to_string(),
        });
    }

    // 1. Weather check if query is weather-related
    let q_lower = q_clean.to_lowercase();
    if q_lower.starts_with("weather in ") || q_lower.starts_with("weather ") || q_lower.starts_with("cuaca di ") || q_lower.starts_with("cuaca ") {
        let city = q_clean
            .trim_start_matches("weather in ")
            .trim_start_matches("weather ")
            .trim_start_matches("cuaca di ")
            .trim_start_matches("cuaca ")
            .trim();
        if let Some(w_item) = check_weather(city) {
            return Ok(SearchResponse {
                query: query.clone(),
                results: vec![w_item],
                source: "weather".to_string(),
            });
        }
    }

    // 2. If Tavily API Key is provided
    if let Some(key) = api_key {
        if !key.trim().is_empty() {
            if let Ok(t_results) = search_tavily(&key, q_clean, limit) {
                if !t_results.is_empty() {
                    return Ok(SearchResponse {
                        query: query.clone(),
                        results: t_results,
                        source: "tavily".to_string(),
                    });
                }
            }
        }
    }

    // 3. Explicit engine requests
    if engine.as_deref() == Some("wikipedia") {
        let wiki_items = search_wikipedia_fulltext(q_clean, limit);
        return Ok(SearchResponse {
            query: query.clone(),
            results: wiki_items,
            source: "wikipedia".to_string(),
        });
    }

    if engine.as_deref() == Some("google_news") || engine.as_deref() == Some("news") {
        let news_items = search_google_news(q_clean, limit);
        return Ok(SearchResponse {
            query: query.clone(),
            results: news_items,
            source: "google_news".to_string(),
        });
    }

    if engine.as_deref() == Some("bing") {
        if let Ok(b_results) = search_bing_html(q_clean, limit) {
            if !b_results.is_empty() {
                return Ok(SearchResponse {
                    query: query.clone(),
                    results: b_results,
                    source: "bing".to_string(),
                });
            }
        }
    }

    // 4. Smart Auto Engine:
    // A. News, latest events, releases, cars, updates
    let is_news_query = [
        "latest", "news", "released", "release", "launch", "launched", "today", "yesterday",
        "update", "berita", "terbaru", "rilis", "mobil", "car", "honda", "toyota", "presiden",
        "politik", "harga", "market", "sport", "score", "game", "match"
    ].iter().any(|&k| q_lower.contains(k));

    if is_news_query {
        let news = search_google_news(q_clean, limit);
        if !news.is_empty() {
            return Ok(SearchResponse {
                query: query.clone(),
                results: news,
                source: "google_news".to_string(),
            });
        }
    }

    // B. Dining, restaurants, food, cafes, places, hotels
    let is_places_query = [
        "restaurant", "resto", "makan", "cafe", "kafe", "food", "hotel", "wisata",
        "kuliner", "dining", "place", "tempat", "bogor", "jakarta", "bandung", "bali"
    ].iter().any(|&k| q_lower.contains(k));

    if is_places_query {
        let news_places = search_google_news(q_clean, limit);
        let osm_places = search_osm_places(q_clean, limit);
        let mut combined = news_places;
        for p in osm_places {
            if combined.len() < limit {
                combined.push(p);
            }
        }
        if !combined.is_empty() {
            return Ok(SearchResponse {
                query: query.clone(),
                results: combined,
                source: "places_and_news".to_string(),
            });
        }
    }

    // C. Try Google News first for general fresh web inquiries
    let g_news = search_google_news(q_clean, limit);
    if !g_news.is_empty() {
        return Ok(SearchResponse {
            query: query.clone(),
            results: g_news,
            source: "google_news".to_string(),
        });
    }

    // D. Try Bing Search (verified with relevance filter)
    if let Ok(bing_results) = search_bing_html(q_clean, limit) {
        if !bing_results.is_empty() {
            return Ok(SearchResponse {
                query: query.clone(),
                results: bing_results,
                source: "bing".to_string(),
            });
        }
    }

    // E. Wikipedia full-text search fallback
    let wiki_items = search_wikipedia_fulltext(q_clean, limit);
    if !wiki_items.is_empty() {
        return Ok(SearchResponse {
            query: query.clone(),
            results: wiki_items,
            source: "wikipedia".to_string(),
        });
    }

    // F. Final fallback
    let wiki_basic = search_wikipedia(q_clean, limit);
    Ok(SearchResponse {
        query: query.clone(),
        results: wiki_basic,
        source: "wikipedia_fallback".to_string(),
    })
}

#[tauri::command]
async fn web_search(
    query: String,
    max_results: Option<usize>,
    engine: Option<String>,
    api_key: Option<String>,
) -> Result<SearchResponse, String> {
    tokio::task::spawn_blocking(move || {
        perform_web_search_sync(query, max_results, engine, api_key)
    })
    .await
    .map_err(|e| format!("Execution error: {}", e))?
}

#[tauri::command]
async fn web_fetch(
    url: String,
    max_chars: Option<usize>,
) -> Result<WebFetchResult, String> {
    let limit = max_chars.unwrap_or(3500);

    let parsed = url::Url::parse(&url).map_err(|e| format!("Invalid URL: {}", e))?;
    let scheme = parsed.scheme().to_lowercase();
    if scheme != "http" && scheme != "https" {
        return Err("Only http and https protocols are permitted".to_string());
    }

    if let Some(host) = parsed.host_str() {
        let h_lower = host.to_lowercase();
        if h_lower == "localhost" || h_lower == "127.0.0.1" || h_lower == "::1" || h_lower.starts_with("127.") {
            return Err("Requests to local host addresses are not allowed in web fetch".to_string());
        }
    } else {
        return Err("URL must specify a valid host".to_string());
    }

    let url_str = parsed.to_string();

    tokio::task::spawn_blocking(move || {
        let output = new_hidden_command("curl")
            .arg("-s")
            .arg("-L")
            .arg("--proto")
            .arg("=http,https")
            .arg("--max-time")
            .arg("15")
            .arg("-A")
            .arg("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36")
            .arg("--")
            .arg(&url_str)
            .output()
            .map_err(|e| format!("Failed to fetch URL: {}", e))?;

        let status = if output.status.success() { 200 } else { 500 };
        let body = String::from_utf8_lossy(&output.stdout).to_string();
        if body.trim().is_empty() {
            return Err("Web page returned empty response".to_string());
        }

        let (title, content) = html_to_clean_text(&body, limit);
        let clean_title = if title.is_empty() { url_str.clone() } else { title };
        let len = content.chars().count();

        Ok(WebFetchResult {
            url: url_str,
            title: clean_title,
            content,
            length: len,
            status,
        })
    })
    .await
    .map_err(|e| format!("Execution error: {}", e))?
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

#[cfg(target_os = "windows")]
mod win_screen_capture {
    use core::ffi::c_void;

    const SM_CXSCREEN: i32 = 0;
    const SM_CYSCREEN: i32 = 1;
    const SRCCOPY: u32 = 0x00CC0020;
    const DIB_RGB_COLORS: u32 = 0;
    const BI_RGB: u32 = 0;

    #[repr(C)]
    struct BitmapInfoHeader {
        bi_size: u32,
        bi_width: i32,
        bi_height: i32,
        bi_planes: u16,
        bi_bit_count: u16,
        bi_compression: u32,
        bi_size_image: u32,
        bi_x_pels_per_meter: i32,
        bi_y_pels_per_meter: i32,
        bi_clr_used: u32,
        bi_clr_important: u32,
    }

    #[repr(C)]
    struct BitmapInfo {
        bmi_header: BitmapInfoHeader,
        bmi_colors: [u32; 1],
    }

    #[link(name = "user32")]
    extern "system" {
        fn SetProcessDPIAware() -> i32;
        fn GetSystemMetrics(n_index: i32) -> i32;
        fn GetDC(hwnd: *mut c_void) -> *mut c_void;
        fn ReleaseDC(hwnd: *mut c_void, hdc: *mut c_void) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        fn CreateCompatibleDC(hdc: *mut c_void) -> *mut c_void;
        fn CreateCompatibleBitmap(hdc: *mut c_void, cx: i32, cy: i32) -> *mut c_void;
        fn SelectObject(hdc: *mut c_void, h: *mut c_void) -> *mut c_void;
        fn BitBlt(
            hdc: *mut c_void,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            hdc_src: *mut c_void,
            x1: i32,
            y1: i32,
            rop: u32,
        ) -> i32;
        fn GetDIBits(
            hdc: *mut c_void,
            hbm: *mut c_void,
            start: u32,
            c_lines: u32,
            lpv_bits: *mut c_void,
            lpbmi: *mut BitmapInfo,
            usage: u32,
        ) -> i32;
        fn DeleteObject(ho: *mut c_void) -> i32;
        fn DeleteDC(hdc: *mut c_void) -> i32;
    }

    struct ScreenDcGuard(*mut c_void);
    impl Drop for ScreenDcGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { ReleaseDC(core::ptr::null_mut(), self.0) };
            }
        }
    }

    struct MemDcGuard(*mut c_void);
    impl Drop for MemDcGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { DeleteDC(self.0) };
            }
        }
    }

    struct BitmapGuard(*mut c_void);
    impl Drop for BitmapGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { DeleteObject(self.0) };
            }
        }
    }

    pub fn capture_primary_screen_jpeg() -> Result<Vec<u8>, String> {
        unsafe { SetProcessDPIAware() };

        let width = unsafe { GetSystemMetrics(SM_CXSCREEN) };
        let height = unsafe { GetSystemMetrics(SM_CYSCREEN) };
        if width <= 0 || height <= 0 {
            return Err("Invalid primary screen dimensions".to_string());
        }

        let screen_dc = ScreenDcGuard(unsafe { GetDC(core::ptr::null_mut()) });
        if screen_dc.0.is_null() {
            return Err("GetDC failed".to_string());
        }

        let mem_dc = MemDcGuard(unsafe { CreateCompatibleDC(screen_dc.0) });
        if mem_dc.0.is_null() {
            return Err("CreateCompatibleDC failed".to_string());
        }

        let bitmap = BitmapGuard(unsafe { CreateCompatibleBitmap(screen_dc.0, width, height) });
        if bitmap.0.is_null() {
            return Err("CreateCompatibleBitmap failed".to_string());
        }

        let old_obj = unsafe { SelectObject(mem_dc.0, bitmap.0) };
        if old_obj.is_null() {
            return Err("SelectObject failed".to_string());
        }

        let blt_ok = unsafe {
            BitBlt(
                mem_dc.0,
                0,
                0,
                width,
                height,
                screen_dc.0,
                0,
                0,
                SRCCOPY,
            )
        };
        let blt_err = if blt_ok == 0 {
            Some(std::io::Error::last_os_error())
        } else {
            None
        };
        // Deselect bitmap before calling GetDIBits (required by Win32 GetDIBits contract).
        unsafe { SelectObject(mem_dc.0, old_obj) };

        if let Some(os_err) = blt_err {
            return Err(format!(
                "BitBlt screen capture failed ({}x{}): {}",
                width, height, os_err
            ));
        }

        let mut bmi = BitmapInfo {
            bmi_header: BitmapInfoHeader {
                bi_size: std::mem::size_of::<BitmapInfoHeader>() as u32,
                bi_width: width,
                bi_height: -height, // Top-down DIB
                bi_planes: 1,
                bi_bit_count: 32,
                bi_compression: BI_RGB,
                bi_size_image: 0,
                bi_x_pels_per_meter: 0,
                bi_y_pels_per_meter: 0,
                bi_clr_used: 0,
                bi_clr_important: 0,
            },
            bmi_colors: [0],
        };

        let pixel_count = (width as usize) * (height as usize);
        let mut bgra = vec![0u8; pixel_count * 4];
        let lines = unsafe {
            GetDIBits(
                mem_dc.0,
                bitmap.0,
                0,
                height as u32,
                bgra.as_mut_ptr() as *mut c_void,
                &mut bmi,
                DIB_RGB_COLORS,
            )
        };
        if lines == 0 {
            return Err("GetDIBits failed".to_string());
        }

        encode_bgra_to_jpeg(width as u32, height as u32, &bgra)
    }

    pub fn encode_bgra_to_jpeg(width: u32, height: u32, bgra: &[u8]) -> Result<Vec<u8>, String> {
        if width == 0 || height == 0 {
            return Err("Invalid image dimensions".to_string());
        }
        let expected_len = (width as usize)
            .checked_mul(height as usize)
            .and_then(|n| n.checked_mul(4))
            .ok_or_else(|| "Image dimensions overflow".to_string())?;
        if bgra.len() != expected_len {
            return Err("BGRA buffer length mismatch".to_string());
        }

        let mut rgb = Vec::with_capacity((width as usize) * (height as usize) * 3);
        for chunk in bgra.chunks_exact(4) {
            rgb.push(chunk[2]);
            rgb.push(chunk[1]);
            rgb.push(chunk[0]);
        }

        let img = image::RgbImage::from_raw(width, height, rgb)
            .ok_or_else(|| "Failed to build RGB image from screen buffer".to_string())?;

        let max_dim = width.max(height);
        let final_img = if max_dim > 1280 {
            let ratio = 1280.0 / (max_dim as f64);
            let new_w = ((width as f64 * ratio).round() as u32).max(1);
            let new_h = ((height as f64 * ratio).round() as u32).max(1);
            image::imageops::resize(&img, new_w, new_h, image::imageops::FilterType::Triangle)
        } else {
            img
        };

        let mut jpeg_bytes = Vec::new();
        let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg_bytes, 80);
        encoder
            .encode(
                final_img.as_raw(),
                final_img.width(),
                final_img.height(),
                image::ExtendedColorType::Rgb8,
            )
            .map_err(|e| format!("JPEG encoding failed: {}", e))?;

        Ok(jpeg_bytes)
    }
}

#[tauri::command]
async fn capture_screen(interactive: Option<bool>) -> Result<String, String> {
    #[cfg(target_os = "macos")]
    {
        tokio::task::spawn_blocking(move || {
            use std::process::Command;
            use base64::Engine;
            use std::time::{SystemTime, UNIX_EPOCH};

            let ts = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis();
            let tmp_path = get_app_temp_dir().join(format!("cap_{}_{}.jpg", std::process::id(), ts));
            let tmp_str = tmp_path.to_string_lossy().to_string();

            let mut cmd = Command::new("screencapture");
            cmd.arg("-x").arg("-t").arg("jpg");

            if interactive.unwrap_or(false) {
                // Interactive mouse selection mode (crosshair)
                cmd.arg("-i");
            } else {
                // Main display screenshot
                cmd.arg("-m");
            }
            cmd.arg(&tmp_str);

            let output = cmd.output().map_err(|e| format!("Failed to run screencapture: {}", e))?;
            if !output.status.success() {
                let err_msg = String::from_utf8_lossy(&output.stderr);
                return Err(format!("Screenshot capture failed: {}", err_msg));
            }

            if !tmp_path.exists() {
                return Err("Screenshot was cancelled".to_string());
            }

            // Downsample and compress with macOS native `sips`.
            // Clamps max dimension to 1280px with 80% JPEG quality.
            // This drastically reduces multimodal token count (~80% reduction) and ensures
            // local models like Qwen2.5-Omni / Qwen2-VL process the image fast without OOM or timeouts.
            let _ = Command::new("sips")
                .arg("-s")
                .arg("formatOptions")
                .arg("80")
                .arg("-Z")
                .arg("1280")
                .arg(&tmp_str)
                .output();

            let bytes = std::fs::read(&tmp_path).map_err(|e| format!("Failed to read capture: {}", e))?;
            let _ = std::fs::remove_file(&tmp_path);

            if bytes.is_empty() {
                return Err("Captured screenshot is empty".to_string());
            }

            let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
            Ok(format!("data:image/jpeg;base64,{}", b64))
        })
        .await
        .map_err(|e| format!("Execution error: {}", e))?
    }
    #[cfg(target_os = "windows")]
    {
        let _ = interactive;
        tokio::task::spawn_blocking(move || {
            use base64::Engine;
            let bytes = win_screen_capture::capture_primary_screen_jpeg()?;
            if bytes.is_empty() {
                return Err("Captured screenshot is empty".to_string());
            }
            let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
            Ok(format!("data:image/jpeg;base64,{}", b64))
        })
        .await
        .map_err(|e| format!("Execution error: {}", e))?
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Err("Screen capture is currently supported on macOS and Windows".to_string())
    }
}

#[derive(Clone, serde::Serialize, serde::Deserialize, Debug, Default)]
pub struct ActiveAppInfo {
    pub app_name: String,
    pub window_title: String,
}

#[derive(Clone, serde::Serialize, serde::Deserialize, Debug, Default)]
pub struct ClipboardContent {
    pub text: String,
    pub length: usize,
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
async fn get_active_app() -> Result<ActiveAppInfo, String> {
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
                    let app_name = parts.get(0).unwrap_or(&"").trim().to_string();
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

#[tauri::command]
async fn read_clipboard() -> Result<ClipboardContent, String> {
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
            let output = new_hidden_command("powershell")
                .args(["-NoProfile", "-Command", "Get-Clipboard"])
                .output();
            if let Ok(out) = output {
                if out.status.success() {
                    let text = String::from_utf8_lossy(&out.stdout).to_string();
                    let length = text.chars().count();
                    return Ok(ClipboardContent { text, length });
                }
            }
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
        Ok(ClipboardContent {
            text: String::new(),
            length: 0,
        })
    })
    .await
    .map_err(|e| format!("Clipboard read error: {}", e))?
}

#[tauri::command]
async fn write_clipboard(text: String) -> Result<bool, String> {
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
            use std::io::Write;
            let mut child = new_hidden_command("clip")
                .stdin(std::process::Stdio::piped())
                .spawn()
                .map_err(|e| e.to_string())?;
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(text.as_bytes());
            }
            let status = child.wait().map_err(|e| e.to_string())?;
            return Ok(status.success());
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
            set_fullscreen_height,
            toggle_fullscreen_height,
            get_fullscreen_height_status,
            get_cursor_relative,
            start_idle_watcher,
            speak_macos_native,
            stop_macos_native,
            get_macos_voices,
            lm_studio_models,
            lm_studio_chat,
            web_search,
            web_fetch,
            capture_screen,
            get_active_app,
            read_clipboard,
            write_clipboard
        ])
        .run(tauri::generate_context!())
        .expect("error running tauri app");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_html_cleaning() {
        let html = "<html><head><title>Test Page</title><script>var x = 1;</script></head><body><h1>Hello &amp; Welcome!</h1><p>This is a paragraph &quot;with quotes&quot;.</p></body></html>";
        let (title, text) = html_to_clean_text(html, 100);
        assert_eq!(title, "Test Page");
        assert!(text.contains("Hello & Welcome!"));
        assert!(text.contains("with quotes"));
        assert!(!text.contains("var x"));
    }

    #[test]
    fn test_decode_bing_url() {
        let raw = "https://www.bing.com/ck/a?!&&p=123&u=a1aHR0cHM6Ly9leGFtcGxlLmNvbQ&ntb=1";
        let decoded = decode_bing_url(raw);
        assert_eq!(decoded, "https://example.com");
    }

    #[tokio::test]
    async fn test_live_search() {
        let res = web_search("Rust programming language".to_string(), Some(3), None, None).await;
        assert!(res.is_ok());
        let val = res.unwrap();
        assert!(!val.results.is_empty());
        println!("Search results count: {}", val.results.len());
        println!("Top result: {} -> {}", val.results[0].title, val.results[0].url);
    }

    #[tokio::test]
    async fn test_live_fetch() {
        let res = web_fetch("https://example.com".to_string(), Some(500)).await;
        assert!(res.is_ok());
        let val = res.unwrap();
        assert_eq!(val.title, "Example Domain");
        assert!(val.content.contains("Example Domain"));
    }

    #[tokio::test]
    async fn test_web_fetch_security_rejects_file_protocol() {
        let res = web_fetch("file:///etc/hosts".to_string(), Some(500)).await;
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Only http and https"));
    }

    #[tokio::test]
    async fn test_web_fetch_security_rejects_loopback() {
        let res = web_fetch("http://localhost:8080/secret".to_string(), Some(500)).await;
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("local host"));
    }

    #[tokio::test]
    async fn test_lm_studio_models_rejects_invalid_scheme() {
        let res = lm_studio_models(Some("file:///etc/models".to_string())).await;
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Only http and https"));
    }

    #[tokio::test]
    async fn test_get_active_app() {
        let res = get_active_app().await;
        assert!(res.is_ok());
        let info = res.unwrap();
        assert!(!info.app_name.is_empty());
    }

    #[tokio::test]
    async fn test_clipboard_read_write() {
        let test_payload = "mochi_test_clipboard_12345".to_string();
        let write_res = write_clipboard(test_payload.clone()).await;
        assert!(write_res.is_ok());
        let read_res = read_clipboard().await;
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
        let jpeg = win_screen_capture::encode_bgra_to_jpeg(width, height, &bgra)
            .expect("JPEG encoding should succeed");
        assert!(jpeg.starts_with(&[0xFF, 0xD8, 0xFF]));
        let decoded = image::load_from_memory(&jpeg).expect("Encoded JPEG should decode");
        assert_eq!(decoded.width(), 1280);
        assert_eq!(decoded.height(), 720);
    }

    #[cfg(target_os = "windows")]
    #[ignore = "Requires an active interactive desktop display surface"]
    #[tokio::test]
    async fn test_capture_screen_windows() {
        let res = capture_screen(Some(false)).await;
        assert!(res.is_ok(), "capture_screen failed: {:?}", res.err());
        let val = res.unwrap();
        assert!(val.starts_with("data:image/jpeg;base64,"));
        assert!(val.len() > 1000, "captured image unexpectedly small: {}", val.len());
    }
}
