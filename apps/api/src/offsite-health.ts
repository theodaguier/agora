/** State of the off-site backup from the update service's record (pure: tested, shown in Status). */
import { defineMessages, tr, type Locale } from "./i18n";

/** One nightly run missed is tolerated; two are an incident. */
export const OFFSITE_STALE_MS = 48 * 60 * 60_000;

export type Offsite = { configured: boolean; at: string | null; repoBytes: number | null; maxBytes: number };
export type OffsiteHealth = { state: "ok" | "warn" | "down" | "off"; detail: string };

const messages = defineMessages({
  en: {
    off: "Not configured (RESTIC_REPOSITORY in infra/.env).",
    never: "No successful off-site backup recorded.",
    stale: (ago: string) => `Last successful off-site backup ${ago} ago: is agora-backup.timer running?`,
    tooBig: (size: string, max: string) => `Repository at ${size}, above ${max}: old snapshots are not being purged.`,
    ok: (ago: string, size: string) => `Last copy ${ago} ago, repository at ${size}.`,
    hours: (n: number) => (n === 1 ? "1 hour" : `${n} hours`),
    days: (n: number) => (n === 1 ? "1 day" : `${n} days`),
    unknownSize: "unknown size",
  },
  fr: {
    off: "Non configurée (RESTIC_REPOSITORY dans infra/.env).",
    never: "Aucune sauvegarde hors site réussie enregistrée.",
    stale: (ago: string) => `Dernière sauvegarde hors site réussie il y a ${ago} : agora-backup.timer tourne-t-il ?`,
    tooBig: (size: string, max: string) => `Dépôt à ${size}, au-delà de ${max} : les anciens snapshots ne sont pas purgés.`,
    ok: (ago: string, size: string) => `Dernière copie il y a ${ago}, dépôt à ${size}.`,
    hours: (n: number) => (n === 1 ? "1 heure" : `${n} heures`),
    days: (n: number) => (n === 1 ? "1 jour" : `${n} jours`),
    unknownSize: "taille inconnue",
  },
});

const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

function ago(ms: number, locale: Locale) {
  const t = tr(messages, locale);
  const hours = Math.max(0, Math.floor(ms / 3_600_000));
  return hours < 48 ? t.hours(hours) : t.days(Math.floor(hours / 24));
}

/** Red when the last copy is too old (or missing), orange when the repository outgrew its ceiling. */
export function offsiteHealth(o: Offsite | null | undefined, now: number, locale: Locale): OffsiteHealth {
  const t = tr(messages, locale);
  if (!o?.configured) return { state: "off", detail: t.off };
  const at = o.at ? Date.parse(o.at) : NaN;
  if (Number.isNaN(at)) return { state: "down", detail: t.never };
  if (now - at > OFFSITE_STALE_MS) return { state: "down", detail: t.stale(ago(now - at, locale)) };
  if (o.repoBytes !== null && o.repoBytes > o.maxBytes) return { state: "warn", detail: t.tooBig(gb(o.repoBytes), gb(o.maxBytes)) };
  return { state: "ok", detail: t.ok(ago(now - at, locale), o.repoBytes === null ? t.unknownSize : gb(o.repoBytes)) };
}

