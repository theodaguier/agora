import { randomBytes } from "node:crypto";
import { unlink, utimes, writeFile } from "node:fs/promises";
import type { Server, ServerWebSocket, Socket, TCPSocketListener } from "bun";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";

/**
 * The browser of the Mac someone runs the desktop app on (apps/desktop local_browser.rs): while the app
 * is open, the browser of their own conversations (theirs alone, with their bots) is a Chrome on that Mac,
 * without a window of its own, rather than a Chromium on this server. Sites see the Mac's address and it
 * renders on the Mac; it shows inside Agora (the conversation's screen), and the bots drive it, through
 * its DevTools.
 *
 * The app holds one WebSocket to this API (it opens it, so a Mac behind any router works) and carries
 * TCP connections inside it, like `ssh -L`: for each conversation, this API listens on a port of
 * 127.0.0.1 and every connection to it becomes a stream to that conversation's Chrome on the Mac. Its
 * DevTools endpoint is then an ordinary local one (http://127.0.0.1:<port>) that screen.ts and the
 * engines' Playwright use unchanged.
 *
 * Frames, binary: 1 byte kind, 4 bytes stream id (big-endian), then the payload.
 * OPEN (API → app) carries the conversation id, DATA the bytes, CLOSE nothing.
 * Text frames are JSON: `start`/`stop` a conversation's Chrome (API → app), `started` (app → API).
 */

const OPEN = 1;
const DATA = 2;
const CLOSE = 3;

/** A ticket lets the desktop app open its socket (it can't send the session cookie itself). */
const TICKET_MS = 60_000;
/** Waiting for Chrome to start on the Mac. */
const START_MS = 20_000;
/** A conversation's Chrome closes after this long unused (no bot turn, nobody driving it), as on the server. */
const IDLE_MS = 30 * 60_000;
/** screen.ts forgets records older than 30 min: refreshed at most this often while in use. */
const TOUCH_MS = 60_000;

type Started = { conversation: string; ok: boolean; error?: string };

type Tunnel = { listener: TCPSocketListener<StreamData>; endpoint: string; record: string; touched: number; idle?: ReturnType<typeof setTimeout> };
type StreamData = { id: number; queue: Uint8Array[]; closing?: boolean };

type Bridge = {
  ws: ServerWebSocket<SocketData>;
  userId: string;
  tunnels: Map<string, Tunnel>;
  /** A port of 127.0.0.1 whose connections reach this Mac's own SSH server (code sessions on it, code-device.ts). */
  ssh: TCPSocketListener<StreamData> | null;
  streams: Map<number, Socket<StreamData>>;
  next: number;
  waiting: Map<string, (s: Started) => void>;
};
export type SocketData = { userId: string; bridge?: Bridge };

const tickets = new Map<string, { userId: string; expires: number }>();
/** One Mac per person: the app opened last. */
const bridges = new Map<string, Bridge>();

export function localBrowserTicket(userId: string) {
  const now = Date.now();
  for (const [t, v] of tickets) if (v.expires < now) tickets.delete(t);
  const ticket = randomBytes(32).toString("hex");
  tickets.set(ticket, { userId, expires: now + TICKET_MS });
  return ticket;
}

const frame = (kind: number, id: number, payload?: Uint8Array) => {
  const out = new Uint8Array(5 + (payload?.byteLength ?? 0));
  out[0] = kind;
  new DataView(out.buffer).setUint32(1, id);
  if (payload) out.set(payload, 5);
  return out;
};

/** Writes to a local socket without losing what it can't take yet (flushed on `drain`). */
function write(sock: Socket<StreamData>, bytes: Uint8Array) {
  if (sock.data.queue.length) return void sock.data.queue.push(bytes);
  const n = sock.write(bytes);
  if (n < bytes.byteLength) sock.data.queue.push(bytes.subarray(Math.max(0, n)));
}
function flush(sock: Socket<StreamData>) {
  const q = sock.data.queue;
  while (q.length) {
    const head = q[0]!;
    const n = sock.write(head);
    if (n < head.byteLength) {
      q[0] = head.subarray(Math.max(0, n));
      return;
    }
    q.shift();
  }
  if (sock.data.closing) sock.end();
}

function touch(t: Tunnel) {
  if (Date.now() - t.touched < TOUCH_MS) return;
  t.touched = Date.now();
  void utimes(t.record, new Date(), new Date()).catch(() => {});
}

function closeTunnel(b: Bridge, conversationId: string) {
  const t = b.tunnels.get(conversationId);
  if (!t) return;
  b.tunnels.delete(conversationId);
  clearTimeout(t.idle);
  t.listener.stop(true);
  void unlink(t.record).catch(() => {});
}

/** (Re)starts the countdown to closing a conversation's Chrome on the Mac. */
function armIdle(b: Bridge, conversationId: string) {
  const t = b.tunnels.get(conversationId);
  if (!t) return;
  clearTimeout(t.idle);
  t.idle = setTimeout(() => {
    b.ws.send(JSON.stringify({ type: "stop", conversation: conversationId }));
    closeTunnel(b, conversationId);
  }, IDLE_MS);
  t.idle.unref?.();
}

/** A local port whose every connection becomes a stream to `target` on the Mac (a conversation's Chrome, or "ssh"). */
function listenFor(b: Bridge, target: string, onOpen?: () => void) {
  return Bun.listen<StreamData>({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      open(sock) {
        const id = b.next++;
        sock.data = { id, queue: [] };
        b.streams.set(id, sock);
        b.ws.send(frame(OPEN, id, new TextEncoder().encode(target)));
        onOpen?.();
      },
      data(sock, bytes) {
        b.ws.send(frame(DATA, sock.data.id, bytes));
      },
      drain: flush,
      close(sock) {
        if (b.streams.delete(sock.data.id)) b.ws.send(frame(CLOSE, sock.data.id));
      },
      error() {},
    },
  });
}

function tunnel(b: Bridge, conversationId: string, record: string): Tunnel {
  const existing = b.tunnels.get(conversationId);
  if (existing) return existing;
  const listener = Bun.listen<StreamData>({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      open(sock) {
        const id = b.next++;
        sock.data = { id, queue: [] };
        b.streams.set(id, sock);
        b.ws.send(frame(OPEN, id, new TextEncoder().encode(conversationId)));
        const t = b.tunnels.get(conversationId);
        if (t) touch(t);
      },
      data(sock, bytes) {
        b.ws.send(frame(DATA, sock.data.id, bytes));
      },
      drain: flush,
      close(sock) {
        if (b.streams.delete(sock.data.id)) b.ws.send(frame(CLOSE, sock.data.id));
      },
      error() {},
    },
  });
  const t: Tunnel = { listener, endpoint: `http://127.0.0.1:${listener.port}`, record, touched: 0 };
  b.tunnels.set(conversationId, t);
  return t;
}

/** The conversation's only human, when it has exactly one (their own conversation with bots). */
async function soleMember(conversationId: string) {
  const rows = await db.select({ userId: schema.conversationMember.userId }).from(schema.conversationMember).where(eq(schema.conversationMember.conversationId, conversationId)).limit(2);
  return rows.length === 1 ? rows[0]!.userId : null;
}

/**
 * The conversation's browser on its member's Mac: its DevTools endpoint (http://127.0.0.1:<port>), Chrome
 * started there when needed; null when the conversation isn't theirs alone, their app isn't open, or
 * Chrome didn't start (the server's own browser then). `record` is where screen.ts finds it
 * (`<prefix>.json`, from screenEnv).
 */
export async function localBrowser(conversationId: string, record: string): Promise<string | null> {
  if (!bridges.size) return null;
  const userId = await soleMember(conversationId);
  const b = userId ? bridges.get(userId) : undefined;
  if (!b) return null;
  const started = await new Promise<Started>((resolve) => {
    const timer = setTimeout(() => resolve({ conversation: conversationId, ok: false, error: "timeout" }), START_MS);
    b.waiting.set(conversationId, (s) => {
      clearTimeout(timer);
      resolve(s);
    });
    b.ws.send(JSON.stringify({ type: "start", conversation: conversationId }));
  });
  b.waiting.delete(conversationId);
  if (!started.ok || bridges.get(b.userId) !== b) {
    if (started.error) console.error(`local browser: ${started.error}`);
    return null;
  }
  const t = tunnel(b, conversationId, `${record}.json`);
  await writeFile(t.record, JSON.stringify({ cdp: t.endpoint }));
  t.touched = Date.now();
  armIdle(b, conversationId);
  return t.endpoint;
}

/** Pushes back the moment the conversation's Chrome closes on the Mac, if it runs there. */
export function keepLocalBrowser(conversationId: string) {
  for (const b of bridges.values()) if (b.tunnels.has(conversationId)) armIdle(b, conversationId);
}

/** Whether the conversation's browser runs on a Mac now (members may then drive it: it doesn't reach this server's network). */
export function isLocalBrowser(conversationId: string) {
  for (const b of bridges.values()) if (b.tunnels.has(conversationId)) return true;
  return false;
}

/* ---------- the socket (index.ts hands it to Bun) ---------- */

export const LOCAL_BROWSER_PATH = "/api/local-browser/connect";

/** The desktop app's socket: upgraded here when its ticket is valid, before Hono sees the request. */
export function upgradeLocalBrowser(req: Request, server: Server<SocketData>): Response | undefined {
  const url = new URL(req.url);
  if (url.pathname !== LOCAL_BROWSER_PATH) return;
  const ticket = url.searchParams.get("ticket") ?? "";
  const found = tickets.get(ticket);
  tickets.delete(ticket);
  if (!found || found.expires < Date.now()) return new Response("forbidden", { status: 403 });
  if (server.upgrade(req, { data: { userId: found.userId } })) return new Response(null);
  return new Response("upgrade required", { status: 426 });
}

/* ---------- the Mac's SSH server, for code sessions (code-device.ts) ---------- */

/** What the Mac's app says of itself once connected, and what it answers. */
export type DeviceMessage = { type: "hello"; user?: string; sshd?: boolean } | { type: "authorized"; ok?: boolean; error?: string };
let deviceHandler: ((userId: string, msg: DeviceMessage) => void) | null = null;
let deviceGone: ((userId: string) => void) | null = null;
/** Who hears of the Macs (code-device.ts): set once at startup, kept out of here to avoid an import cycle. */
export function onDeviceMessages(handler: (userId: string, msg: DeviceMessage) => void, gone: (userId: string) => void) {
  deviceHandler = handler;
  deviceGone = gone;
}

/** The person's Mac is connected (their desktop app is open). */
export const deviceConnected = (userId: string) => bridges.has(userId);

/** A port of 127.0.0.1 reaching the person's Mac's SSH server, opened once per connection; null when their app isn't open. */
export function deviceSshPort(userId: string): number | null {
  const b = bridges.get(userId);
  if (!b) return null;
  b.ssh ??= listenFor(b, "ssh");
  return b.ssh.port;
}

/** A message to the person's app. */
export function sendToDevice(userId: string, msg: Record<string, unknown>) {
  bridges.get(userId)?.ws.send(JSON.stringify(msg));
}

function drop(b: Bridge) {
  b.ssh?.stop(true);
  b.ssh = null;
  for (const id of [...b.tunnels.keys()]) closeTunnel(b, id);
  for (const sock of b.streams.values()) sock.end();
  b.streams.clear();
  for (const [conversation, resolve] of b.waiting) resolve({ conversation, ok: false, error: "disconnected" });
  b.waiting.clear();
}

export const localBrowserSocket = {
  // Chrome's screencast frames are big: room for them, and no idle cut (the app pings).
  maxPayloadLength: 64 * 1024 * 1024,
  idleTimeout: 120,
  open(ws: ServerWebSocket<SocketData>) {
    const previous = bridges.get(ws.data.userId);
    const b: Bridge = { ws, userId: ws.data.userId, tunnels: new Map(), ssh: null, streams: new Map(), next: 1, waiting: new Map() };
    ws.data.bridge = b;
    bridges.set(b.userId, b);
    if (previous) {
      drop(previous);
      previous.ws.close(4000, "replaced");
    }
  },
  message(ws: ServerWebSocket<SocketData>, message: string | Buffer) {
    const b = ws.data.bridge;
    if (!b) return;
    if (typeof message === "string") {
      try {
        const msg = JSON.parse(message);
        if (msg.type === "started" && typeof msg.conversation === "string") b.waiting.get(msg.conversation)?.(msg);
        // That Chrome quit on the Mac: the screen goes blank, the next turn starts it again.
        if (msg.type === "stopped" && typeof msg.conversation === "string") closeTunnel(b, msg.conversation);
        if (msg.type === "hello" || msg.type === "authorized") deviceHandler?.(b.userId, msg);
      } catch {
        // Not ours.
      }
      return;
    }
    if (message.byteLength < 5) return;
    const kind = message[0];
    const id = message.readUInt32BE(1);
    const sock = b.streams.get(id);
    if (!sock) return;
    if (kind === DATA) write(sock, message.subarray(5));
    else if (kind === CLOSE) {
      b.streams.delete(id);
      // What the Mac sent before closing still goes out first.
      if (sock.data.queue.length) sock.data.closing = true;
      else sock.end();
    }
  },
  close(ws: ServerWebSocket<SocketData>) {
    const b = ws.data.bridge;
    if (!b) return;
    drop(b);
    if (bridges.get(b.userId) === b) {
      bridges.delete(b.userId);
      deviceGone?.(b.userId);
    }
  },
};
