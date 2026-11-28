use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
    Emitter,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

use crate::tts::stop_tracked_speech;
use crate::voice_server::stop_voice_server;
use crate::window::show_pet_window_internal;

pub fn setup_tray_and_shortcuts(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let quit = MenuItem::with_id(app, "quit", "Quit Mochi", true, None::<&str>)?;
    let show = MenuItem::with_id(app, "show", "Summon Mochi", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;

    let tray_icon = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png")).ok();

    let mut tray_builder = TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("Mochi Pet 🍡")
        .show_menu_on_left_click(false)
        .icon_as_template(true)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "quit" => {
                stop_voice_server();
                stop_tracked_speech();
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

    let _tray = tray_builder.build(app)?;

    #[cfg(desktop)]
    {
        let app_handle = app.handle().clone();
        if let Ok(shortcut) = "CmdOrCtrl+Shift+P".parse::<Shortcut>() {
            let _ = app
                .global_shortcut()
                .on_shortcut(shortcut, move |_app, _shortcut, _event| {
                    show_pet_window_internal(&app_handle);
                    let _ = app_handle.emit("tray_summon", ());
                });
        }
    }

    Ok(())
}
