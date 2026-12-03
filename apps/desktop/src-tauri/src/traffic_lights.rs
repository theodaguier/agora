//! The traffic lights, at the start of the sidebar header's row (apps/web: `desktop-app:pl-22` makes
//! room for them). wry places them once, when its view first draws; AppKit lays the title bar out
//! again when the window is shown, resized or leaves full screen and puts them back in the corner,
//! so they are placed again then.

use tauri::{Runtime, WebviewWindow};

/// Centre line of the sidebar header's row: its top padding (14 px) and half its height (36 px).
const ROW_CENTER: f64 = 32.0;
/// Left edge of the close button.
pub const X: f64 = 16.0;
/// Top of the buttons (16 px tall) on that line; also what wry is given at creation.
pub const Y: f64 = ROW_CENTER - 8.0;

#[cfg(target_os = "macos")]
pub fn place<R: Runtime>(window: &WebviewWindow<R>) {
  use objc2_app_kit::{NSView, NSWindow, NSWindowButton};
  use objc2_core_foundation::CGPoint;

  let Ok(ns_window) = window.ns_window() else { return };
  // The pointer is only touched on the main thread, where AppKit wants it.
  let ns_window = ns_window as usize;
  let _ = window.run_on_main_thread(move || unsafe {
    let window = &*(ns_window as *const NSWindow);
    let buttons: Vec<_> = [NSWindowButton::CloseButton, NSWindowButton::MiniaturizeButton, NSWindowButton::ZoomButton]
      .into_iter()
      .filter_map(|kind| window.standardWindowButton(kind))
      .collect();
    let [close, miniaturize, ..] = buttons.as_slice() else { return };
    let Some(container) = close.superview().and_then(|v| v.superview()) else { return };

    // The title bar's container twice the centre line tall, at the window's top: centred in it,
    // the buttons sit on that line.
    let height = ROW_CENTER * 2.0;
    let mut frame = NSView::frame(&container);
    frame.size.height = height;
    frame.origin.y = window.frame().size.height - height;
    container.setFrame(frame);

    let spacing = NSView::frame(miniaturize).origin.x - NSView::frame(close).origin.x;
    for (i, button) in buttons.iter().enumerate() {
      let size = NSView::frame(button).size;
      button.setFrameOrigin(CGPoint::new(X + i as f64 * spacing, (height - size.height) / 2.0));
    }
  });
}

#[cfg(not(target_os = "macos"))]
pub fn place<R: Runtime>(_window: &WebviewWindow<R>) {}
