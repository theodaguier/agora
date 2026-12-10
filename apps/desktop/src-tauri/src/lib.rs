//! Agora for the desktop: a native window (the system's WebView, no bundled browser) showing the
//! organization's own Agora. The interface is the instance's web app, served by the instance, so it
//! is always the one that goes with its API. The app adds what a browser tab lacks: a window of its
//! own, notifications, the Dock badge, links that open in the browser.

mod local_browser;
mod menu;
mod server;
mod traffic_lights;

use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::{
  webview::NewWindowResponse, AppHandle, Manager, RunEvent, Theme, TitleBarStyle, Url, WebviewUrl, WebviewWindow,
  WebviewWindowBuilder, WindowEvent,
};
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri_plugin_opener::OpenerExt;

pub const MAIN: &str = "main";
const INIT_SCRIPT: &str = include_str!("desktop.js");

/// The app's own page (asks which Agora to open), in development served by Vite.
pub fn connect_page(app: &AppHandle) -> Url {
  if cfg!(dev) {
    if let Some(url) = app.config().build.dev_url.clone() {
      return url;
    }
  }
  let page = if cfg!(windows) { "http://tauri.localhost/index.html" } else { "tauri://localhost/index.html" };
  page.parse().expect("static url")
}

/// Pages the main window shows itself: the connect page and the current Agora. Anything else is
/// someone else's site, for the browser.
fn stays_in_app(app: &AppHandle, url: &Url) -> bool {
  if matches!(url.scheme(), "tauri" | "about" | "data" | "blob") {
    return true;
  }
  let origin = url.origin();
  origin == connect_page(app).origin() || server::current(app).is_some_and(|s| s.origin() == origin)
}

fn open_in_browser(app: &AppHandle, url: &Url) {
  if matches!(url.scheme(), "http" | "https" | "mailto" | "tel") {
    let _ = app.opener().open_url(url.as_str(), None::<&str>);
  }
}

static POPUPS: AtomicUsize = AtomicUsize::new(0);

/// `window.open`: a blank window is the app's own flow (an OAuth sign-in it fills in, then watches
/// until it closes), so it opens here, sharing the session. A link to a page goes to the browser.
fn new_window(app: &AppHandle, url: Url, features: tauri::webview::NewWindowFeatures) -> NewWindowResponse<tauri::Wry> {
  if url.scheme() != "about" {
    open_in_browser(app, &url);
    return NewWindowResponse::Deny;
  }
  let label = format!("popup-{}", POPUPS.fetch_add(1, Ordering::Relaxed));
  match WebviewWindowBuilder::new(app, label, WebviewUrl::External(url))
    .window_features(features)
    .title("Agora")
    .inner_size(560.0, 720.0)
    .on_document_title_changed(|window, title| {
      let _ = window.set_title(&title);
    })
    .build()
  {
    Ok(window) => NewWindowResponse::Create { window },
    Err(_) => NewWindowResponse::Deny,
  }
}

fn main_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
  let start = match server::current(app) {
    Some(url) => {
      server::allow_ipc(app, &url)?;
      url
    }
    None => connect_page(app),
  };
  let nav = app.clone();
  let popup = app.clone();
  let window = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::External(start))
    .title("Agora")
    .inner_size(1280.0, 820.0)
    // Below 768 px the web app switches to its phone layout.
    .min_inner_size(900.0, 600.0)
    .title_bar_style(TitleBarStyle::Overlay)
    .hidden_title(true)
    .initialization_script(INIT_SCRIPT)
    // Hidden behind other windows for about five minutes, WebKit suspends the page: the live stream,
    // notifications and the Dock badge stop until it is shown again, and a running session looks frozen.
    .background_throttling(BackgroundThrottlingPolicy::Disabled)
    // Files dragged from the Finder go to the page (the conversation's and the code session's drop
    // zones): Tauri's own drop handler would take them first and the page would never see them.
    .disable_drag_drop_handler()
    .on_navigation(move |url| {
      if stays_in_app(&nav, url) {
        return true;
      }
      open_in_browser(&nav, url);
      false
    })
    .on_new_window(move |url, features| new_window(&popup, url, features))
    .visible(false)
    .build()?;
  // The ground of the app (the sidebar's), so nothing flashes white before the first paint.
  let ground = match window.theme().unwrap_or(Theme::Light) {
    Theme::Dark => tauri::window::Color(0x14, 0x15, 0x17, 0xff),
    _ => tauri::window::Color(0xfa, 0xfa, 0xfa, 0xff),
  };
  let _ = window.set_background_color(Some(ground));
  traffic_lights::install(&window);
  window.show()?;
  Ok(window)
}

fn show_main(app: &AppHandle) {
  if let Some(window) = app.get_webview_window(MAIN) {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    // A second launch brings the open window forward instead.
    .plugin(tauri_plugin_single_instance::init(|app, _, _| show_main(app)))
    .plugin(tauri_plugin_window_state::Builder::default().build())
    .plugin(tauri_plugin_notification::init())
    .plugin(tauri_plugin_opener::init())
    .manage(server::State::default())
    .manage(local_browser::State::default())
    .menu(menu::build)
    .on_menu_event(menu::handle)
    .invoke_handler(tauri::generate_handler![
      server::current_server,
      server::connect,
      local_browser::local_browser_wanted,
      local_browser::local_browser_connect
    ])
    .setup(|app| {
      local_browser::init(app.handle());
      main_window(app.handle())?;
      Ok(())
    })
    .on_window_event(|window, event| {
      // Closing the window keeps the app (and its notifications) running, as on any Mac app.
      if let WindowEvent::CloseRequested { api, .. } = event {
        if window.label() == MAIN && cfg!(target_os = "macos") {
          api.prevent_close();
          let _ = window.hide();
        }
      }
    })
    .build(tauri::generate_context!())
    .expect("error while building Agora")
    .run(|app, event| {
      // The Dock icon clicked with no window on screen.
      match event {
        RunEvent::Reopen { has_visible_windows: false, .. } => show_main(app),
        // The agents' Chromes this app started stop with it.
        RunEvent::Exit => {
          local_browser::disconnect(app);
          local_browser::stop_all(app);
        }
        _ => {}
      }
    });
}
