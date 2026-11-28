use std::collections::HashMap;
use std::path::{Path, PathBuf};

const SERVICE_NAME: &str = "com.mochicompanion.pet";
const ALLOWED_KEYS: [&str; 2] = ["llm_api_key", "tavily_api_key"];

fn validate_key_name(key: &str) -> Result<(), String> {
    if ALLOWED_KEYS.contains(&key) {
        Ok(())
    } else {
        Err(format!("Unsupported secure key name: {}", key))
    }
}

#[cfg(target_os = "windows")]
pub mod dpapi {
    use core::ffi::c_void;

    const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x1;

    #[repr(C)]
    struct DataBlob {
        cb_data: u32,
        pb_data: *mut u8,
    }

    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(
            p_data_in: *const DataBlob,
            sz_data_descr: *const u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
        fn CryptUnprotectData(
            p_data_in: *const DataBlob,
            ppsz_data_descr: *mut *mut u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(h_mem: *mut c_void) -> *mut c_void;
    }

    pub fn protect(plain: &[u8]) -> Result<Vec<u8>, String> {
        let mut input_buf = plain.to_vec();
        let blob_in = DataBlob {
            cb_data: input_buf.len() as u32,
            pb_data: if input_buf.is_empty() {
                core::ptr::null_mut()
            } else {
                input_buf.as_mut_ptr()
            },
        };
        let mut blob_out = DataBlob {
            cb_data: 0,
            pb_data: core::ptr::null_mut(),
        };
        let ok = unsafe {
            CryptProtectData(
                &blob_in,
                core::ptr::null(),
                core::ptr::null(),
                core::ptr::null_mut(),
                core::ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut blob_out,
            )
        };
        if ok == 0 {
            return Err(format!(
                "CryptProtectData failed: {}",
                std::io::Error::last_os_error()
            ));
        }
        let result = unsafe {
            if blob_out.pb_data.is_null() || blob_out.cb_data == 0 {
                Vec::new()
            } else {
                std::slice::from_raw_parts(blob_out.pb_data, blob_out.cb_data as usize).to_vec()
            }
        };
        if !blob_out.pb_data.is_null() {
            unsafe { LocalFree(blob_out.pb_data as *mut c_void) };
        }
        Ok(result)
    }

    pub fn unprotect(cipher: &[u8]) -> Result<Vec<u8>, String> {
        if cipher.is_empty() {
            return Ok(Vec::new());
        }
        let mut input_buf = cipher.to_vec();
        let blob_in = DataBlob {
            cb_data: input_buf.len() as u32,
            pb_data: input_buf.as_mut_ptr(),
        };
        let mut blob_out = DataBlob {
            cb_data: 0,
            pb_data: core::ptr::null_mut(),
        };
        let ok = unsafe {
            CryptUnprotectData(
                &blob_in,
                core::ptr::null_mut(),
                core::ptr::null(),
                core::ptr::null_mut(),
                core::ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut blob_out,
            )
        };
        if ok == 0 {
            return Err(format!(
                "CryptUnprotectData failed: {}",
                std::io::Error::last_os_error()
            ));
        }
        let result = unsafe {
            if blob_out.pb_data.is_null() || blob_out.cb_data == 0 {
                Vec::new()
            } else {
                std::slice::from_raw_parts(blob_out.pb_data, blob_out.cb_data as usize).to_vec()
            }
        };
        if !blob_out.pb_data.is_null() {
            unsafe { LocalFree(blob_out.pb_data as *mut c_void) };
        }
        Ok(result)
    }
}

fn default_vault_path() -> PathBuf {
    #[cfg(target_os = "windows")]
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    #[cfg(not(target_os = "windows"))]
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
        .unwrap_or_else(std::env::temp_dir);

    base.join(SERVICE_NAME).join("vault.json")
}

fn read_vault_map(path: &Path) -> HashMap<String, String> {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return HashMap::new();
    };
    serde_json::from_str::<HashMap<String, String>>(&raw).unwrap_or_default()
}

fn write_vault_map(path: &Path, map: &HashMap<String, String>) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create vault dir: {}", e))?;
    }
    let json = serde_json::to_string_pretty(map).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| format!("Failed to write vault: {}", e))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

#[cfg(target_os = "windows")]
pub fn set_key_in_vault(path: &Path, key: &str, value: &str) -> Result<(), String> {
    use base64::Engine;
    validate_key_name(key)?;
    let mut map = read_vault_map(path);
    let trimmed = value.trim();
    if trimmed.is_empty() {
        map.remove(key);
    } else {
        let encrypted = dpapi::protect(trimmed.as_bytes())?;
        let encoded = base64::engine::general_purpose::STANDARD.encode(&encrypted);
        map.insert(key.to_string(), encoded);
    }
    write_vault_map(path, &map)
}

#[cfg(target_os = "windows")]
pub fn get_key_from_vault(path: &Path, key: &str) -> Result<String, String> {
    use base64::Engine;
    validate_key_name(key)?;
    let map = read_vault_map(path);
    let Some(encoded) = map.get(key) else {
        return Ok(String::new());
    };
    let encrypted = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .map_err(|e| format!("Failed to decode vault entry: {}", e))?;
    let plain = dpapi::unprotect(&encrypted)?;
    String::from_utf8(plain).map_err(|e| format!("Invalid UTF-8 in vault entry: {}", e))
}

pub fn set_secure_key(key: &str, value: &str) -> Result<(), String> {
    validate_key_name(key)?;
    let trimmed = value.trim();

    #[cfg(target_os = "windows")]
    {
        return set_key_in_vault(&default_vault_path(), key, trimmed);
    }

    #[cfg(target_os = "macos")]
    {
        if trimmed.is_empty() {
            let _ = std::process::Command::new("/usr/bin/security")
                .args(["delete-generic-password", "-a", key, "-s", SERVICE_NAME])
                .output();
            return Ok(());
        }
        let out = std::process::Command::new("/usr/bin/security")
            .args([
                "add-generic-password",
                "-U",
                "-a",
                key,
                "-s",
                SERVICE_NAME,
                "-w",
                trimmed,
            ])
            .output()
            .map_err(|e| format!("Failed to invoke macOS security CLI: {}", e))?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr);
            return Err(format!("macOS Keychain save failed: {}", err.trim()));
        }
        return Ok(());
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let path = default_vault_path();
        let mut map = read_vault_map(&path);
        if trimmed.is_empty() {
            map.remove(key);
        } else {
            map.insert(key.to_string(), trimmed.to_string());
        }
        write_vault_map(&path, &map)
    }
}

pub fn get_secure_key(key: &str) -> Result<String, String> {
    validate_key_name(key)?;

    #[cfg(target_os = "windows")]
    {
        return get_key_from_vault(&default_vault_path(), key);
    }

    #[cfg(target_os = "macos")]
    {
        let out = std::process::Command::new("/usr/bin/security")
            .args(["find-generic-password", "-a", key, "-s", SERVICE_NAME, "-w"])
            .output()
            .map_err(|e| format!("Failed to invoke macOS security CLI: {}", e))?;
        if !out.status.success() {
            return Ok(String::new());
        }
        return Ok(String::from_utf8_lossy(&out.stdout).trim().to_string());
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let map = read_vault_map(&default_vault_path());
        Ok(map.get(key).cloned().unwrap_or_default())
    }
}

#[derive(Clone, serde::Serialize, serde::Deserialize, Debug, Default)]
pub struct SecureKeysPayload {
    pub api_key: String,
    pub tavily_api_key: String,
}

#[tauri::command]
pub async fn get_secure_keys() -> Result<SecureKeysPayload, String> {
    tokio::task::spawn_blocking(|| {
        let api_key = get_secure_key("llm_api_key")?;
        let tavily_api_key = get_secure_key("tavily_api_key")?;
        Ok(SecureKeysPayload {
            api_key,
            tavily_api_key,
        })
    })
    .await
    .map_err(|e| format!("Failed to read secure keys: {}", e))?
}

#[tauri::command]
pub async fn set_secure_keys(
    api_key: Option<String>,
    tavily_api_key: Option<String>,
) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || {
        if let Some(k) = api_key {
            set_secure_key("llm_api_key", &k)?;
        }
        if let Some(t) = tavily_api_key {
            set_secure_key("tavily_api_key", &t)?;
        }
        Ok(true)
    })
    .await
    .map_err(|e| format!("Failed to save secure keys: {}", e))?
}
