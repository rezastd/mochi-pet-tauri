#[cfg(target_os = "windows")]
pub mod win_screen_capture {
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
                bi_height: -height,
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
pub async fn capture_screen(interactive: Option<bool>) -> Result<String, String> {
    #[cfg(target_os = "macos")]
    {
        tokio::task::spawn_blocking(move || {
            use base64::Engine;
            use std::process::Command;
            use std::time::{SystemTime, UNIX_EPOCH};

            let ts = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis();
            let tmp_path = crate::cmd_util::get_app_temp_dir()
                .join(format!("cap_{}_{}.jpg", std::process::id(), ts));
            let tmp_str = tmp_path.to_string_lossy().to_string();

            let mut cmd = Command::new("screencapture");
            cmd.arg("-x").arg("-t").arg("jpg");

            if interactive.unwrap_or(false) {
                cmd.arg("-i");
            } else {
                cmd.arg("-m");
            }
            cmd.arg(&tmp_str);

            let output = cmd
                .output()
                .map_err(|e| format!("Failed to run screencapture: {}", e))?;
            if !output.status.success() {
                let err_msg = String::from_utf8_lossy(&output.stderr);
                return Err(format!("Screenshot capture failed: {}", err_msg));
            }

            if !tmp_path.exists() {
                return Err("Screenshot was cancelled".to_string());
            }

            let _ = Command::new("sips")
                .arg("-s")
                .arg("formatOptions")
                .arg("80")
                .arg("-Z")
                .arg("1280")
                .arg(&tmp_str)
                .output();

            let bytes =
                std::fs::read(&tmp_path).map_err(|e| format!("Failed to read capture: {}", e))?;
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
        let _ = interactive;
        Err("Screen capture is currently supported on macOS and Windows".to_string())
    }
}
