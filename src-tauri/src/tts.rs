use std::sync::Mutex;

static ACTIVE_SPEECH_CHILDREN: Mutex<Vec<std::process::Child>> = Mutex::new(Vec::new());

pub fn stop_tracked_speech() {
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

#[tauri::command]
pub fn speak_macos_native(
    text: String,
    voice: Option<String>,
    _rate: Option<u32>,
) -> Result<(), String> {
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

        use std::hash::{Hash, Hasher};
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        edge_voice.hash(&mut hasher);
        text.hash(&mut hasher);
        let hash = hasher.finish();
        let mp3_path = crate::cmd_util::get_app_temp_dir().join(format!("tts_{:x}.mp3", hash));
        let mp3_str = mp3_path.to_string_lossy().to_string();

        let text_clone = text.clone();
        let edge_v = edge_voice.to_string();
        let r_s = rate_str.to_string();
        let p_s = pitch_str.to_string();
        let fb_v = fallback_voice.to_string();

        std::thread::spawn(move || {
            let cached_ok = std::fs::metadata(&mp3_path)
                .map(|m| m.len() > 256)
                .unwrap_or(false);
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
                        synth_ok = std::fs::metadata(&mp3_path)
                            .map(|m| m.len() > 256)
                            .unwrap_or(false);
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

        let mut cmd = crate::cmd_util::new_hidden_command("powershell");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", ps_script])
            .env("MOCHI_TTS_TEXT", &text)
            .env("MOCHI_TTS_RATE", sapi_rate);

        let child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start Windows TTS: {}", e))?;
        register_speech_child(child);
    }
    Ok(())
}

#[tauri::command]
pub fn stop_macos_native() -> Result<(), String> {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        stop_tracked_speech();
    }
    Ok(())
}

#[tauri::command]
pub fn get_macos_voices() -> Result<Vec<String>, String> {
    Ok(vec![
        "Ana".to_string(),
        "Maisie".to_string(),
        "Ava".to_string(),
        "Aria".to_string(),
        "Jenny".to_string(),
    ])
}
