mod oauth;
use one_core::one_package;
use unikit_bridge::tauri_support;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri_support::with_app_commands(
        tauri_support::register_with_events(one_package(), tauri::Builder::default()),
        tauri::generate_handler![oauth::browser_login, oauth::cancel_login],
    )
    .run(tauri::generate_context!())
    .expect("failed to run one desktop application");
}
