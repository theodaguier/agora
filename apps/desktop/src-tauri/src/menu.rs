//! The menu bar: the standard Mac menus (Edit's copy and paste are what make them work in the
//! WebView), and what the app itself adds: switching Agora, reload, the page in the browser.

use tauri::{
  menu::{AboutMetadata, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu},
  AppHandle, Manager, Runtime,
};
use tauri_plugin_opener::OpenerExt;

struct Labels {
  switch: &'static str,
  edit: &'static str,
  view: &'static str,
  window: &'static str,
  reload: &'static str,
  back: &'static str,
  forward: &'static str,
  browser: &'static str,
}

fn labels() -> Labels {
  let french = sys_locale::get_locale().is_some_and(|l| l.to_lowercase().starts_with("fr"));
  if french {
    Labels {
      switch: "Changer d'Agora…",
      edit: "Édition",
      view: "Présentation",
      window: "Fenêtre",
      reload: "Recharger",
      back: "Précédent",
      forward: "Suivant",
      browser: "Ouvrir dans le navigateur",
    }
  } else {
    Labels {
      switch: "Switch Agora…",
      edit: "Edit",
      view: "View",
      window: "Window",
      reload: "Reload",
      back: "Back",
      forward: "Forward",
      browser: "Open in Browser",
    }
  }
}

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
  let l = labels();
  let about = AboutMetadata { name: Some("Agora".into()), ..Default::default() };
  let app_menu = Submenu::with_items(
    app,
    "Agora",
    true,
    &[
      &PredefinedMenuItem::about(app, None, Some(about))?,
      &PredefinedMenuItem::separator(app)?,
      &MenuItem::with_id(app, "switch", l.switch, true, None::<&str>)?,
      &PredefinedMenuItem::separator(app)?,
      &PredefinedMenuItem::services(app, None)?,
      &PredefinedMenuItem::separator(app)?,
      &PredefinedMenuItem::hide(app, None)?,
      &PredefinedMenuItem::hide_others(app, None)?,
      &PredefinedMenuItem::show_all(app, None)?,
      &PredefinedMenuItem::separator(app)?,
      &PredefinedMenuItem::quit(app, None)?,
    ],
  )?;
  let edit = Submenu::with_items(
    app,
    l.edit,
    true,
    &[
      &PredefinedMenuItem::undo(app, None)?,
      &PredefinedMenuItem::redo(app, None)?,
      &PredefinedMenuItem::separator(app)?,
      &PredefinedMenuItem::cut(app, None)?,
      &PredefinedMenuItem::copy(app, None)?,
      &PredefinedMenuItem::paste(app, None)?,
      &PredefinedMenuItem::select_all(app, None)?,
    ],
  )?;
  let view = Submenu::with_items(
    app,
    l.view,
    true,
    &[
      &MenuItem::with_id(app, "reload", l.reload, true, Some("CmdOrCtrl+R"))?,
      &MenuItem::with_id(app, "back", l.back, true, Some("CmdOrCtrl+["))?,
      &MenuItem::with_id(app, "forward", l.forward, true, Some("CmdOrCtrl+]"))?,
      &PredefinedMenuItem::separator(app)?,
      &MenuItem::with_id(app, "browser", l.browser, true, None::<&str>)?,
      &PredefinedMenuItem::separator(app)?,
      &PredefinedMenuItem::fullscreen(app, None)?,
    ],
  )?;
  let window = Submenu::with_items(
    app,
    l.window,
    true,
    &[
      &PredefinedMenuItem::minimize(app, None)?,
      &PredefinedMenuItem::maximize(app, None)?,
      &PredefinedMenuItem::separator(app)?,
      &PredefinedMenuItem::close_window(app, None)?,
    ],
  )?;
  Menu::with_items(app, &[&app_menu, &edit, &view, &window])
}

pub fn handle(app: &AppHandle, event: MenuEvent) {
  let Some(window) = app.get_webview_window(crate::MAIN) else { return };
  match event.id().as_ref() {
    "switch" => {
      let _ = window.navigate(crate::connect_page(app));
    }
    "reload" => {
      let _ = window.eval("location.reload()");
    }
    "back" => {
      let _ = window.eval("history.back()");
    }
    "forward" => {
      let _ = window.eval("history.forward()");
    }
    "browser" => {
      if let Ok(url) = window.url() {
        if url.scheme().starts_with("http") && crate::server::current(app).is_some_and(|s| s.origin() == url.origin()) {
          let _ = app.opener().open_url(url.as_str(), None::<&str>);
        }
      }
    }
    _ => {}
  }
}
