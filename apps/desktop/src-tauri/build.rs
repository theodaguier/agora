fn main() {
  // The app's own commands, each allowed by name: the connect page gets the server ones
  // (capabilities/default.json), the instance's pages the browser ones (server.rs allow_ipc).
  let commands = tauri_build::AppManifest::new().commands(&["current_server", "connect", "local_browser_wanted", "local_browser_connect"]);
  tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands)).expect("tauri build");
}
