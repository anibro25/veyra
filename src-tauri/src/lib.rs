mod commands;
mod db;
mod files;
mod music;
mod workspace;
#[cfg(windows)]
mod win;

use std::sync::Mutex;
use tauri::{Emitter, Manager};

/// Document paths passed on the command line when VEYRA was started.
pub struct LaunchFiles(pub Mutex<Vec<String>>);

/// Command-line arguments that are documents to open or veyra:// links.
fn document_args(args: &[String]) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .filter(|a| a.starts_with("veyra://") || std::path::Path::new(a).is_file())
        .cloned()
        .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let args: Vec<String> = std::env::args().collect();

    tauri::Builder::default()
        // Must be registered first: a second launch forwards its files to this window.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
            let files = document_args(&argv);
            if !files.is_empty() {
                let _ = app.emit("open-files", files);
            }
        }))
        .plugin(
            // Size, position and maximized state are restored; window decorations are not, so an
            // older saved state can never bring the system title bar back on top of VEYRA's own.
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::all()
                        & !tauri_plugin_window_state::StateFlags::DECORATIONS
                        & !tauri_plugin_window_state::StateFlags::VISIBLE,
                )
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(music::Music::default())
        .manage(LaunchFiles(Mutex::new(document_args(&args))))
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = db::open(&dir.join("veyra.db"))?;
            app.manage(db::Db(Mutex::new(conn)));
            // Windows draws VEYRA's own title bar; make sure the system one is off even if an
            // earlier version saved it as on.
            #[cfg(windows)]
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_decorations(false);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::read_file,
            commands::file_info,
            commands::list_pdfs_in_folder,
            commands::take_launch_files,
            commands::app_data_dir,
            commands::get_settings,
            commands::set_setting,
            commands::record_open,
            commands::get_document,
            commands::list_documents,
            commands::update_view_state,
            commands::set_document_flags,
            commands::set_thumbnail,
            commands::forget_document,
            commands::clear_history,
            commands::list_bookmarks,
            commands::add_bookmark,
            commands::rename_bookmark,
            commands::delete_bookmark,
            commands::move_bookmark,
            commands::link_protocol_status,
            commands::set_link_protocol,
            workspace::list_annotations,
            workspace::save_annotations,
            workspace::copy_document_layer,
            workspace::find_backlinks,
            workspace::list_canvases,
            workspace::get_canvas,
            workspace::save_canvas,
            workspace::delete_canvas,
            workspace::list_signatures,
            workspace::add_signature,
            workspace::delete_signature,
            files::write_file,
            files::import_wallpaper,
            files::platform,
            files::backups_dir,
            commands::save_session,
            commands::load_session,
            commands::backup_database,
            commands::apply_mica,
            commands::open_with_status,
            commands::set_open_with,
            music::music_search,
            music::music_trending,
            music::music_import,
            music::music_match,
            music::music_lyrics,
            music::music_player_url,
            music::music_scan,
            music::music_read_files,
            music::music_file_url,
            music::music_artwork,
            music::music_playlists,
            music::music_save_playlist,
            music::music_delete_playlist,
        ])
        .run(tauri::generate_context!())
        .expect("error while running VEYRA");
}
