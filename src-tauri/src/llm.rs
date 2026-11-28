use crate::cmd_util::new_hidden_command;

#[tauri::command]
pub async fn lm_studio_models(base_url: Option<String>) -> Result<String, String> {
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
pub async fn lm_studio_chat(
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

        // Pipe payload via stdin to prevent ARG_MAX when payload contains base64 vision images.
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
