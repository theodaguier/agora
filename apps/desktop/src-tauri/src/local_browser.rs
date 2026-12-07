//! The agents' browser on this Mac (apps/api local-browser.ts). While the app is open, the browser of
//! one's own conversations with bots is a Chrome running here, without a window of its own, instead of
//! a Chromium on the server: sites see this Mac's address and pages render here. It shows inside Agora
//! (the conversation's screen), where one drives it as the bots do, through its DevTools.
//!
//! The app keeps one WebSocket open to its Agora (it opens it, so any router works) and carries TCP
//! connections inside it, like `ssh -L`: the API opens a stream, the app connects it to that
//! conversation's Chrome DevTools port on 127.0.0.1. That port never leaves the Mac otherwise.
//! Each conversation gets its own Chrome profile (its own sign-ins, kept between launches), as on the
//! server. One can turn it off in the Agora menu.
//!
//! The same socket makes this Mac a place for its owner's code sessions (apps/api code-device.ts): the
//! app says who runs it and whether Remote Login is on, adds the key Agora sends to ~/.ssh/authorized_keys
//! with `from="127.0.0.1,::1"` (usable only through this tunnel), and connects "ssh" streams to the
//! Mac's own SSH server. Agora then drives the session as on any machine, in this Mac's Orca.

use futures_util::{SinkExt, StreamExt};
use std::{
  collections::HashMap,
  fs,
  net::TcpStream as StdTcpStream,
  path::PathBuf,
  process::{Child, Command, Stdio},
  sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
  },
  time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, WebviewWindow};
use tokio::{
  io::{AsyncReadExt, AsyncWriteExt},
  net::TcpStream,
  sync::mpsc,
};
use tokio_tungstenite::tungstenite::Message;

const OPEN: u8 = 1;
const DATA: u8 = 2;
const CLOSE: u8 = 3;

/// The Chromium browsers that can be driven over DevTools, the first one installed wins.
const BROWSERS: &[&str] = &[
  "Google Chrome.app/Contents/MacOS/Google Chrome",
  "Chromium.app/Contents/MacOS/Chromium",
  "Brave Browser.app/Contents/MacOS/Brave Browser",
  "Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
];

struct Chrome {
  /// None when it was already running (started by an earlier launch of the app).
  child: Option<Child>,
  port: u16,
  profile: PathBuf,
}

impl Chrome {
  fn kill(mut self) {
    match self.child.as_mut() {
      Some(child) => {
        let _ = child.kill();
        let _ = child.wait();
      }
      // Not ours to wait for: its profile names it.
      None => {
        let _ = Command::new("pkill").arg("-f").arg(format!("--user-data-dir={}", self.profile.display())).status();
      }
    }
  }
}

pub struct State {
  enabled: AtomicBool,
  /// Sends to the open socket; None while disconnected.
  conn: Mutex<Option<mpsc::UnboundedSender<Event>>>,
  chromes: Mutex<HashMap<String, Chrome>>,
}

impl Default for State {
  fn default() -> Self {
    State { enabled: AtomicBool::new(true), conn: Mutex::new(None), chromes: Mutex::new(HashMap::new()) }
  }
}

enum Event {
  /// To the API as is.
  Send(Message),
  /// A stream ended on this side (its Chrome connection closed).
  Closed(u32),
  /// The socket must close (turned off, or replaced).
  Quit,
}

#[derive(serde::Serialize, serde::Deserialize)]
struct Saved {
  enabled: bool,
}

fn config_file(app: &AppHandle) -> Option<PathBuf> {
  app.path().app_config_dir().ok().map(|dir| dir.join("local-browser.json"))
}

/// On unless turned off in the menu.
pub fn enabled_on_disk(app: &AppHandle) -> bool {
  config_file(app)
    .and_then(|f| fs::read(f).ok())
    .and_then(|b| serde_json::from_slice::<Saved>(&b).ok())
    .is_none_or(|s| s.enabled)
}

fn state(app: &AppHandle) -> tauri::State<'_, State> {
  app.state::<State>()
}

pub fn init(app: &AppHandle) {
  state(app).enabled.store(enabled_on_disk(app), Ordering::Relaxed);
}

/// The menu's switch: off closes the socket and this Mac's agent browsers.
pub fn set_enabled(app: &AppHandle, enabled: bool) {
  let s = state(app);
  s.enabled.store(enabled, Ordering::Relaxed);
  if let Some(file) = config_file(app) {
    if let Some(dir) = file.parent() {
      let _ = fs::create_dir_all(dir);
    }
    let _ = fs::write(file, serde_json::to_vec(&Saved { enabled }).unwrap_or_default());
  }
  if !enabled {
    disconnect(app);
    stop_all(app);
  }
}

pub fn disconnect(app: &AppHandle) {
  if let Some(tx) = state(app).conn.lock().unwrap().take() {
    let _ = tx.send(Event::Quit);
  }
}

/// Every Chrome this app started (the app quits, or the switch is turned off).
pub fn stop_all(app: &AppHandle) {
  let chromes: Vec<Chrome> = state(app).chromes.lock().unwrap().drain().map(|(_, c)| c).collect();
  chromes.into_iter().for_each(Chrome::kill);
}

fn profile_dir(app: &AppHandle, conversation: &str) -> Option<PathBuf> {
  let safe: String = conversation.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(64).collect();
  if safe.is_empty() {
    return None;
  }
  app.path().app_data_dir().ok().map(|dir| dir.join("browser").join(safe))
}

fn browser_binary() -> Option<PathBuf> {
  let home = std::env::var_os("HOME").map(PathBuf::from);
  let roots = [Some(PathBuf::from("/Applications")), home.map(|h| h.join("Applications"))];
  BROWSERS.iter().flat_map(|b| roots.iter().flatten().map(move |r| r.join(b))).find(|p| p.exists())
}

/// The DevTools port a Chrome of that profile listens on, if it answers.
fn running_port(profile: &PathBuf) -> Option<u16> {
  let port: u16 = fs::read_to_string(profile.join("DevToolsActivePort")).ok()?.lines().next()?.trim().parse().ok()?;
  StdTcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(500)).ok()?;
  Some(port)
}

/// The conversation's Chrome, started when it isn't running: its DevTools port.
fn start(app: &AppHandle, conversation: &str) -> Result<u16, String> {
  let profile = profile_dir(app, conversation).ok_or("invalid conversation")?;
  {
    let s = state(app);
    let mut chromes = s.chromes.lock().unwrap();
    if let Some(c) = chromes.get_mut(conversation) {
      let exited = c.child.as_mut().is_some_and(|child| child.try_wait().ok().flatten().is_some());
      if !exited && running_port(&profile) == Some(c.port) {
        return Ok(c.port);
      }
      chromes.remove(conversation);
    }
  }
  if let Some(port) = running_port(&profile) {
    state(app).chromes.lock().unwrap().insert(conversation.to_string(), Chrome { child: None, port, profile });
    return Ok(port);
  }
  let binary = browser_binary().ok_or("no Chromium browser on this Mac (Google Chrome, Chromium, Brave or Edge)")?;
  fs::create_dir_all(&profile).map_err(|e| e.to_string())?;
  let _ = fs::remove_file(profile.join("DevToolsActivePort"));
  // No window of its own: it shows inside Agora only (the conversation's screen). Headless, Chrome says
  // so in its user agent ("HeadlessChrome"), which many sites refuse: it introduces itself as the
  // desktop Chrome of the same version instead, as on the server (infra/agora-browser.sh).
  let major = Command::new(&binary)
    .arg("--version")
    .output()
    .ok()
    .and_then(|o| String::from_utf8(o.stdout).ok())
    .and_then(|v| v.split_whitespace().find_map(|w| w.split('.').next().filter(|m| m.len() >= 2 && m.chars().all(|c| c.is_ascii_digit())).map(str::to_string)));
  let mut command = Command::new(binary);
  command
    .arg("--remote-debugging-port=0")
    .arg(format!("--user-data-dir={}", profile.display()))
    .args(["--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-blink-features=AutomationControlled", "--window-size=1280,800"]);
  if let Some(major) = major {
    command.arg(format!(
      "--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{major}.0.0.0 Safari/537.36"
    ));
  }
  let child = command
    .arg("about:blank")
    .stdin(Stdio::null())
    .stdout(Stdio::null())
    .stderr(Stdio::null())
    .spawn()
    .map_err(|e| e.to_string())?;
  let started = Instant::now();
  while started.elapsed() < Duration::from_secs(15) {
    std::thread::sleep(Duration::from_millis(200));
    if let Some(port) = running_port(&profile) {
      state(app).chromes.lock().unwrap().insert(conversation.to_string(), Chrome { child: Some(child), port, profile });
      return Ok(port);
    }
  }
  let mut child = child;
  let _ = child.kill();
  Err("Chrome did not start".into())
}

fn stop(app: &AppHandle, conversation: &str) {
  let removed = state(app).chromes.lock().unwrap().remove(conversation);
  if let Some(c) = removed {
    c.kill();
  }
}

/// Conversations whose Chrome was quit on this Mac since the last look.
fn quit_since(app: &AppHandle) -> Vec<String> {
  let s = state(app);
  let mut chromes = s.chromes.lock().unwrap();
  let gone: Vec<String> = chromes
    .iter_mut()
    .filter_map(|(id, c)| {
      let quit = match c.child.as_mut() {
        Some(child) => child.try_wait().ok().flatten().is_some(),
        None => StdTcpStream::connect_timeout(&([127, 0, 0, 1], c.port).into(), Duration::from_millis(300)).is_err(),
      };
      quit.then(|| id.clone())
    })
    .collect();
  for id in &gone {
    chromes.remove(id);
  }
  gone
}

fn frame(kind: u8, id: u32, payload: &[u8]) -> Message {
  let mut out = Vec::with_capacity(5 + payload.len());
  out.push(kind);
  out.extend_from_slice(&id.to_be_bytes());
  out.extend_from_slice(payload);
  Message::Binary(out.into())
}

fn text(value: serde_json::Value) -> Message {
  Message::Text(value.to_string().into())
}

/// The account running the app, and whether this Mac's SSH server (Remote Login) answers.
fn hello() -> serde_json::Value {
  let user = std::env::var("USER").unwrap_or_default();
  let sshd = StdTcpStream::connect_timeout(&([127, 0, 0, 1], 22).into(), Duration::from_millis(500)).is_ok();
  serde_json::json!({ "type": "hello", "user": user, "sshd": sshd })
}

/// The key of this Mac's machine in Agora, as Agora makes them (an ed25519 key named agora-<machine>).
fn valid_key(key: &str) -> bool {
  let parts: Vec<&str> = key.split(' ').collect();
  parts.len() == 3
    && parts[0] == "ssh-ed25519"
    && !parts[1].is_empty()
    && parts[1].chars().all(|c| c.is_ascii_alphanumeric() || c == '+' || c == '/' || c == '=')
    && parts[2].starts_with("agora-")
    && parts[2].chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// Adds Agora's key to ~/.ssh/authorized_keys, once, usable only from this Mac itself (the tunnel).
fn authorize(key: &str) -> Result<(), String> {
  if !valid_key(key) {
    return Err("invalid key".into());
  }
  let home = std::env::var_os("HOME").map(PathBuf::from).ok_or("no home")?;
  let dir = home.join(".ssh");
  fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let file = dir.join("authorized_keys");
  let current = fs::read_to_string(&file).unwrap_or_default();
  let material = key.split(' ').nth(1).unwrap_or_default();
  if !current.lines().any(|l| l.split_whitespace().any(|w| w == material)) {
    let mut next = current.clone();
    if !next.is_empty() && !next.ends_with('\n') {
      next.push('\n');
    }
    next.push_str(&format!("from=\"127.0.0.1,::1\",restrict,port-forwarding {key}\n"));
    fs::write(&file, next).map_err(|e| e.to_string())?;
  }
  #[cfg(unix)]
  {
    use std::os::unix::fs::PermissionsExt;
    let _ = fs::set_permissions(&dir, fs::Permissions::from_mode(0o700));
    let _ = fs::set_permissions(&file, fs::Permissions::from_mode(0o600));
  }
  Ok(())
}

/// One stream: connects to the Chrome's port, then copies both ways until either side closes.
fn open_stream(id: u32, port: u16, events: mpsc::UnboundedSender<Event>) -> mpsc::UnboundedSender<Vec<u8>> {
  let (tx, mut rx) = mpsc::unbounded_channel::<Vec<u8>>();
  tauri::async_runtime::spawn(async move {
    let Ok(stream) = TcpStream::connect(("127.0.0.1", port)).await else {
      let _ = events.send(Event::Closed(id));
      return;
    };
    let (mut read, mut write) = stream.into_split();
    let out = events.clone();
    let reader = tauri::async_runtime::spawn(async move {
      let mut buf = vec![0u8; 64 * 1024];
      loop {
        match read.read(&mut buf).await {
          Ok(0) | Err(_) => break,
          Ok(n) => {
            if out.send(Event::Send(frame(DATA, id, &buf[..n]))).is_err() {
              break;
            }
          }
        }
      }
      let _ = out.send(Event::Closed(id));
    });
    // An empty chunk: the API closed the stream.
    while let Some(chunk) = rx.recv().await {
      if chunk.is_empty() || write.write_all(&chunk).await.is_err() {
        break;
      }
    }
    let _ = write.shutdown().await;
    let _ = reader.await;
  });
  tx
}

async fn run(app: AppHandle, url: String, events_tx: mpsc::UnboundedSender<Event>, mut events: mpsc::UnboundedReceiver<Event>) {
  let Ok((ws, _)) = tokio_tungstenite::connect_async(url.as_str()).await else { return };
  let (mut sink, mut source) = ws.split();
  // Who runs this Mac, for its owner's code sessions on it.
  let _ = sink.send(text(hello())).await;
  let mut streams: HashMap<u32, mpsc::UnboundedSender<Vec<u8>>> = HashMap::new();
  let mut ping = tokio::time::interval(Duration::from_secs(30));
  let mut watch = tokio::time::interval(Duration::from_secs(5));
  loop {
    tokio::select! {
      msg = source.next() => {
        let Some(Ok(msg)) = msg else { break };
        match msg {
          Message::Binary(bytes) if bytes.len() >= 5 => {
            let id = u32::from_be_bytes([bytes[1], bytes[2], bytes[3], bytes[4]]);
            let payload = &bytes[5..];
            match bytes[0] {
              OPEN => {
                let conversation = String::from_utf8_lossy(payload).to_string();
                // This Mac's own SSH server, for a code session on it.
                let port = if conversation == "ssh" { Some(22) } else { state(&app).chromes.lock().unwrap().get(&conversation).map(|c| c.port) };
                match port {
                  Some(port) => { streams.insert(id, open_stream(id, port, events_tx.clone())); }
                  None => { let _ = sink.send(frame(CLOSE, id, &[])).await; }
                }
              }
              DATA => { if let Some(s) = streams.get(&id) { let _ = s.send(payload.to_vec()); } }
              CLOSE => { if let Some(s) = streams.remove(&id) { let _ = s.send(Vec::new()); } }
              _ => {}
            }
          }
          Message::Text(t) => {
            let Ok(msg) = serde_json::from_str::<serde_json::Value>(t.as_str()) else { continue };
            if msg.get("type").and_then(|t| t.as_str()) == Some("authorize") {
              let key = msg.get("publicKey").and_then(|k| k.as_str()).unwrap_or_default().trim().to_string();
              let reply = match authorize(&key) {
                Ok(()) => serde_json::json!({ "type": "authorized", "ok": true }),
                Err(error) => serde_json::json!({ "type": "authorized", "ok": false, "error": error }),
              };
              let _ = sink.send(text(reply)).await;
              continue;
            }
            let Some(conversation) = msg.get("conversation").and_then(|c| c.as_str()).map(str::to_string) else { continue };
            match msg.get("type").and_then(|t| t.as_str()) {
              Some("start") => {
                let app = app.clone();
                let out = events_tx.clone();
                tauri::async_runtime::spawn_blocking(move || {
                  let reply = match start(&app, &conversation) {
                    Ok(_) => serde_json::json!({ "type": "started", "conversation": conversation, "ok": true }),
                    Err(error) => serde_json::json!({ "type": "started", "conversation": conversation, "ok": false, "error": error }),
                  };
                  let _ = out.send(Event::Send(text(reply)));
                });
              }
              Some("stop") => stop(&app, &conversation),
              _ => {}
            }
          }
          Message::Close(_) => break,
          _ => {}
        }
      }
      event = events.recv() => {
        match event {
          Some(Event::Send(m)) => { if sink.send(m).await.is_err() { break; } }
          Some(Event::Closed(id)) => { if streams.remove(&id).is_some() { let _ = sink.send(frame(CLOSE, id, &[])).await; } }
          Some(Event::Quit) | None => break,
        }
      }
      _ = ping.tick() => { if sink.send(Message::Ping(Default::default())).await.is_err() { break; } }
      _ = watch.tick() => {
        for conversation in quit_since(&app) {
          let _ = sink.send(text(serde_json::json!({ "type": "stopped", "conversation": conversation }))).await;
        }
      }
    }
  }
  let _ = sink.close().await;
}

/// Whether the web app should hand over a ticket: on, and not connected.
#[tauri::command]
pub fn local_browser_wanted(app: AppHandle) -> bool {
  let s = state(&app);
  s.enabled.load(Ordering::Relaxed) && s.conn.lock().unwrap().as_ref().is_none_or(|tx| tx.is_closed())
}

/// Opens the socket with the ticket the signed-in web app got (POST /api/local-browser/ticket).
#[tauri::command]
pub fn local_browser_connect(app: AppHandle, window: WebviewWindow, ticket: String) -> Result<(), String> {
  if !local_browser_wanted(app.clone()) {
    return Ok(());
  }
  // Only from the Agora this app opens, to that same Agora.
  let server = crate::server::current(&app).ok_or("no server")?;
  if window.url().map_err(|e| e.to_string())?.origin() != server.origin() {
    return Err("forbidden".into());
  }
  if ticket.is_empty() || !ticket.chars().all(|c| c.is_ascii_hexdigit()) {
    return Err("invalid ticket".into());
  }
  let mut url = server.join("api/local-browser/connect").map_err(|e| e.to_string())?;
  let scheme = if url.scheme() == "https" { "wss" } else { "ws" };
  url.set_scheme(scheme).map_err(|_| "scheme")?;
  url.set_query(Some(&format!("ticket={ticket}")));
  let (tx, rx) = mpsc::unbounded_channel();
  *state(&app).conn.lock().unwrap() = Some(tx.clone());
  tauri::async_runtime::spawn(run(app, url.to_string(), tx, rx));
  Ok(())
}
