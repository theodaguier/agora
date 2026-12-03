//! The traffic lights, as Mail or Notes have them: an empty unified toolbar makes the title bar
//! 52 pt tall and AppKit itself centres the buttons in it, on every relayout. (Moving the buttons'
//! frames by hand, as wry's inset does, isn't what this macOS draws.) The web app's sidebar header
//! row is centred on the same line (`desktop-app:` in apps/web).

use tauri::{Runtime, WebviewWindow};

#[cfg(target_os = "macos")]
pub fn install<R: Runtime>(window: &WebviewWindow<R>) {
  use objc2::{MainThreadMarker, MainThreadOnly};
  use objc2_app_kit::{NSToolbar, NSWindow, NSWindowToolbarStyle};

  let Ok(ns_window) = window.ns_window() else { return };
  // The pointer is only touched on the main thread, where AppKit wants it.
  let ns_window = ns_window as usize;
  let _ = window.run_on_main_thread(move || {
    let Some(mtm) = MainThreadMarker::new() else { return };
    let window = unsafe { &*(ns_window as *const NSWindow) };
    let toolbar = NSToolbar::init(NSToolbar::alloc(mtm));
    window.setToolbar(Some(&toolbar));
    window.setToolbarStyle(NSWindowToolbarStyle::Unified);
  });
}

#[cfg(not(target_os = "macos"))]
pub fn install<R: Runtime>(_window: &WebviewWindow<R>) {}
