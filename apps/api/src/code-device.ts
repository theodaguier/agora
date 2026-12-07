import { eq, isNull } from "drizzle-orm";
import { db, schema } from "./db";
import { canUseCodeSessions } from "./code-engines";
import { probeCodeMachine } from "./code-machine";
import { deviceConnected, deviceSshPort, onDeviceMessages, sendToDevice, type DeviceMessage } from "./local-browser";
import { createHost, testHost } from "./ssh";

/**
 * « Mon Mac »: the Mac someone runs the desktop app on, as a place for their code sessions, as a machine
 * of Settings › Machines would be, with nothing to set up.
 *
 * The app's socket (local-browser.ts) carries TCP streams; one more kind reaches the Mac's own SSH
 * server (Remote Login), so everything code-machine.ts does over ssh works there unchanged. Agora makes
 * a key for the person's Mac, the app adds it to their authorized_keys with `from="127.0.0.1,::1"`:
 * it only works through the app's tunnel, never from the network. The machine is theirs alone: out of
 * Settings › Machines, of the bots' SSH, and of anyone else's sessions. Its sessions run on their own
 * logins and in their own Orca, where they see them.
 */

const USERNAME = /^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/;

const slug = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24) || "moi";

/** The person's Mac as a machine row, if it was ever connected. */
export async function deviceOf(userId: string) {
  const [h] = await db.select().from(schema.sshHost).where(eq(schema.sshHost.deviceUserId, userId));
  return h ?? null;
}

/** A name no other machine has: mac-<first name>, then -2, -3… */
async function freeName(base: string) {
  for (let i = 1; i < 50; i++) {
    const name = i === 1 ? base : `${base}-${i}`;
    const [other] = await db.select({ id: schema.sshHost.id }).from(schema.sshHost).where(eq(schema.sshHost.name, name));
    if (!other) return name;
  }
  return `${base}-${crypto.randomUUID().slice(0, 4)}`;
}

/** The app said hello: its Mac becomes (again) the person's machine, its key handed over to be authorized. */
async function hello(userId: string, msg: Extract<DeviceMessage, { type: "hello" }>) {
  const [person] = await db.select({ email: schema.user.email, name: schema.user.name }).from(schema.user).where(eq(schema.user.id, userId));
  // Code sessions are their engine's owner's only.
  if (!person || !canUseCodeSessions(person)) return;
  if (!msg.sshd) {
    console.error("code device: Remote Login is off on this Mac, no code sessions there");
    return;
  }
  const username = String(msg.user ?? "");
  const port = deviceSshPort(userId);
  if (!USERNAME.test(username) || !port) return;
  let h = await deviceOf(userId);
  if (!h) {
    const created = await createHost(
      { name: await freeName(`mac-${slug(person.name.split(/\s+/)[0] ?? "")}`), host: "127.0.0.1", port, username, description: `Le Mac de ${person.name}, tant que son app Agora est ouverte.`, excludedAgentIds: [] },
      userId,
    );
    await db.update(schema.sshHost).set({ deviceUserId: userId }).where(eq(schema.sshHost.id, created.id));
    h = await deviceOf(userId);
  } else {
    // The tunnel's port changes with each connection; its host key stays pinned under its alias.
    await db.update(schema.sshHost).set({ host: "127.0.0.1", port, username }).where(eq(schema.sshHost.id, h.id));
  }
  if (h) sendToDevice(userId, { type: "authorize", publicKey: h.publicKey });
}

/** Its key is on the Mac: pinned at the first connection, then what it has for sessions checked. */
async function authorized(userId: string, msg: Extract<DeviceMessage, { type: "authorized" }>) {
  if (!msg.ok) {
    console.error("code device: the key could not be authorized", msg.error ?? "");
    return;
  }
  const h = await deviceOf(userId);
  if (!h) return;
  if (!h.hostKeys) {
    const test = await testHost(h.id);
    if (!test.ok) return console.error("code device: test", test.error);
  }
  const [fresh] = await db.select().from(schema.sshHost).where(eq(schema.sshHost.id, h.id));
  const tools = await probeCodeMachine(fresh!).catch((err) => (console.error("code device: check", err), null));
  if (tools?.git) await db.update(schema.sshHost).set({ codeSessions: true }).where(eq(schema.sshHost.id, h.id));
}

export function startCodeDevices() {
  onDeviceMessages(
    (userId, msg) => {
      const run = msg.type === "hello" ? hello(userId, msg) : authorized(userId, msg);
      void run.catch((err) => console.error("code device", err));
    },
    () => {},
  );
}

/** The person's Mac, when it can take a session now: connected, checked, theirs. */
export async function readyDevice(userId: string) {
  const h = await deviceOf(userId);
  return h && h.codeSessions && h.hostKeys && deviceConnected(userId) ? h : null;
}

/** Machines that aren't someone's Mac (Settings › Machines, the bots' SSH). */
export const notDevice = isNull(schema.sshHost.deviceUserId);
