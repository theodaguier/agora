//! Which Agora the app opens: one instance at a time (each organization hosts its own), remembered
//! in the app's config folder. The session itself is the instance's cookie, kept by the WebView.

use std::{collections::HashSet, fs, path::PathBuf, sync::Mutex, time::Duration};
use tauri::{ipc::CapabilityBuilder, AppHandle, Manager, Url, WebviewWindow};

#[derive(Default)]
pub struct State {
  /// None until it's read from disk; then the instance, if one was chosen.
  current: Mutex<Option<Option<Url>>>,
  /// Origins already given their capability (it can be added only once).
  allowed: Mutex<HashSet<String>>,
}

#[derive(serde::Serialize, serde::Deserialize)]
struct Saved {
  url: String,
}

fn file(app: &AppHandle) -> Option<PathBuf> {
  app.path().app_config_dir().ok().map(|dir| dir.join("server.json"))
}

fn state(app: &AppHandle) -> tauri::State<'_, State> {
  app.state::<State>()
}

/// The Agora this app opens, if one was chosen.
pub fn current(app: &AppHandle) -> Option<Url> {
  let state = state(app);
  let mut current = state.current.lock().unwrap();
  current
    .get_or_insert_with(|| {
      let saved: Saved = serde_json::from_slice(&fs::read(file(app)?).ok()?).ok()?;
      saved.url.parse().ok()
    })
    .clone()
}

fn remember(app: &AppHandle, url: &Url) -> Result<(), String> {
  let path = file(app).ok_or("config")?;
  if let Some(dir) = path.parent() {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
  }
  let json = serde_json::to_vec_pretty(&Saved { url: url.to_string() }).map_err(|e| e.to_string())?;
  fs::write(path, json).map_err(|e| e.to_string())?;
  *state(app).current.lock().unwrap() = Some(Some(url.clone()));
  Ok(())
}

/// What one types ("agora.acme.com", "https://agora.acme.com/c/123") to the instance's origin.
/// Plain http only for this machine and the local network's .local names, as in development.
pub fn normalize(input: &str) -> Option<Url> {
  let input = input.trim();
  let with_scheme = if input.contains("://") { input.to_string() } else { format!("https://{input}") };
  let url: Url = with_scheme.parse().ok()?;
  let host = url.host_str()?;
  let local = host == "localhost" || host == "127.0.0.1" || host.ends_with(".local");
  match url.scheme() {
    "https" => {}
    "http" if local => {}
    _ => return None,
  }
  if !host.contains('.') && !local {
    return None;
  }
  url.origin().ascii_serialization().parse::<Url>().ok()
}

/// An Agora answers `/api/health` with `{ ok: true, version }`.
fn is_agora(url: &Url) -> bool {
  let Ok(health) = url.join("api/health") else { return false };
  let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(8))).build().into();
  agent
    .get(health.as_str())
    .call()
    .ok()
    .and_then(|mut res| res.body_mut().read_json::<serde_json::Value>().ok())
    .is_some_and(|body| body.get("ok") == Some(&serde_json::Value::Bool(true)))
}

/// What the instance's pages may ask of the app: move the window, its Dock badge, notifications, and
/// hand over the ticket that lends this Mac's browser to the agents (local_browser.rs). Nothing else of
/// the machine is reachable from a remote page.
pub fn allow_ipc(app: &AppHandle, url: &Url) -> tauri::Result<()> {
  let origin = url.origin().ascii_serialization();
  let state = state(app);
  let id = {
    let mut allowed = state.allowed.lock().unwrap();
    if !allowed.insert(origin.clone()) {
      return Ok(());
    }
    format!("instance-{}", allowed.len())
  };
  app.add_capability(
    CapabilityBuilder::new(id)
      .remote(origin)
      .window(crate::MAIN)
      .permission("core:window:allow-start-dragging")
      .permission("core:window:allow-internal-toggle-maximize")
      .permission("core:window:allow-set-badge-count")
      .permission("notification:default")
      .permission("allow-local-browser-wanted")
      .permission("allow-local-browser-connect"),
  )
}

#[tauri::command]
pub fn current_server(app: AppHandle) -> Option<String> {
  current(&app).map(|url| url.to_string())
}

/// From the connect page: checks the address is an Agora, remembers it and opens it in the window.
#[tauri::command]
pub async fn connect(app: AppHandle, window: WebviewWindow, server: String) -> Result<(), String> {
  let url = normalize(&server).ok_or("invalid")?;
  let probe = url.clone();
  let ok = tauri::async_runtime::spawn_blocking(move || is_agora(&probe)).await.unwrap_or(false);
  if !ok {
    return Err("unreachable".into());
  }
  remember(&app, &url)?;
  allow_ipc(&app, &url).map_err(|e| e.to_string())?;
  window.navigate(url).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
  use super::normalize;

  #[test]
  fn normalizes_addresses() {
    assert_eq!(normalize("agora.acme.com").unwrap().as_str(), "https://agora.acme.com/");
    assert_eq!(normalize(" https://agora.acme.com/c/123?x=1 ").unwrap().as_str(), "https://agora.acme.com/");
    assert_eq!(normalize("http://localhost:5173").unwrap().as_str(), "http://localhost:5173/");
    assert!(normalize("http://agora.acme.com").is_none());
    assert!(normalize("ftp://agora.acme.com").is_none());
    assert!(normalize("agora").is_none());
    assert!(normalize("").is_none());
  }
}
