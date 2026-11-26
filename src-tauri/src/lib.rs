mod codex;
mod opencode;
mod snapshot;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init());

    // MCP bridge is development-only and must never ship in release builds.
    #[cfg(debug_assertions)]
    {
        builder = builder.plugin(tauri_plugin_mcp_bridge::init());
    }

    builder
        .invoke_handler(tauri::generate_handler![
            opencode::opencode_list_sessions,
            opencode::opencode_load_session,
            opencode::load_text_session,
            codex::codex_list_sessions,
            snapshot::opencode_snapshot_delta,
            snapshot::opencode_snapshot_tree,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
