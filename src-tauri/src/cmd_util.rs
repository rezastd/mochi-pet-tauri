pub fn new_hidden_command(program: &str) -> std::process::Command {
    let mut cmd = std::process::Command::new(program);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

#[cfg(target_os = "macos")]
pub fn get_app_temp_dir() -> std::path::PathBuf {
    let dir = std::env::temp_dir().join("mochi_pet");
    let _ = std::fs::create_dir_all(&dir);
    dir
}
