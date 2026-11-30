/**
 * Watch over the off-site backup (`agora backup-offsite`, a systemd timer on the host).
 * Nothing in the stack runs it, so nothing noticed when its timer stayed stopped for weeks
 * while the old snapshots piled up on R2. Its last successful run, as the update service reads
 * it, shows in the admin's Status tab, and every admin is told (email and phone) when it gets
 * old or the repository grows past its ceiling.
 */
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { env } from "./env";
import { defineMessages, orgLocale, tr } from "./i18n";
import { mailEnabled, sendMail } from "./mail";
import { offsiteHealth, type Offsite, type OffsiteHealth } from "./offsite-health";
import { pushTo } from "./push";

const WATCH_MS = 60 * 60_000;
/** The same problem is repeated once a day until it is fixed. */
const REPEAT_MS = 24 * 60 * 60_000;

const messages = defineMessages({
  en: {
    subject: "Agora: off-site backup needs attention",
    intro: "The off-site backup of this Agora instance has a problem:",
  },
  fr: {
    subject: "Agora : la sauvegarde hors site demande ton attention",
    intro: "La sauvegarde hors site de cette instance Agora a un problème :",
  },
});

/** The update service's view of the off-site backup; throws when it can't be reached. */
export async function readOffsite(signal?: AbortSignal): Promise<Offsite | null> {
  const res = await fetch(`${env.UPDATER_URL}/status`, { headers: { Authorization: `Bearer ${env.UPDATER_TOKEN}` }, signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return ((await res.json()) as { offsite?: Offsite }).offsite ?? null;
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let lastAlert: { state: OffsiteHealth["state"]; at: number } | null = null;

async function watch() {
  const locale = await orgLocale();
  const health = offsiteHealth(await readOffsite(AbortSignal.timeout(10_000)), Date.now(), locale);
  if (health.state === "ok" || health.state === "off") {
    lastAlert = null;
    return;
  }
  // The state, not its wording: "2 days ago" then "3 days ago" is the same incident.
  if (lastAlert?.state === health.state && Date.now() - lastAlert.at < REPEAT_MS) return;
  lastAlert = { state: health.state, at: Date.now() };
  console.error("offsite backup:", health.detail);
  const t = tr(messages, locale);
  const admins = await db.select({ id: schema.user.id, email: schema.user.email }).from(schema.user).where(eq(schema.user.role, "admin"));
  await pushTo(admins.map((a) => a.id), { title: t.subject, body: health.detail, data: {} });
  if (!(await mailEnabled())) return;
  const text = `${t.intro}\n\n${health.detail}`;
  const html = `<p>${escape(t.intro)}</p><p><strong>${escape(health.detail)}</strong></p>`;
  for (const a of admins) await sendMail(a.email, t.subject, html, text).catch((err) => console.error("offsite backup: mail", err));
}

let timer: ReturnType<typeof setInterval> | null = null;

/** Hourly, in production only (the update service is what reads the backup's record). */
export function startOffsiteWatch() {
  if (timer || !env.UPDATER_URL) return;
  const run = () => watch().catch((err) => console.error("offsite backup: watch", err));
  // After startup settles: an update restarts the api, the updater may still be restarting.
  setTimeout(run, 5 * 60_000);
  timer = setInterval(run, WATCH_MS);
}
