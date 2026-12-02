/**
 * Views a bot shows in a conversation with the data it read through a typed
 * connector (integrations.ts): an inbox, events, a draft to confirm… It emits
 * them in a ```view``` block, in the normalized shape of @agora/core, so the
 * app renders them the same way whatever the provider or the engine.
 *
 * A draft is never executed by the app: the employee confirms it (possibly
 * edited) and the bot receives their answer (withViewAction), then acts itself.
 */
import { CHART_TYPES, DRAFT_TYPES, INTEGRATION_TYPES, MAX_CHART_SERIES, MAX_PLACES, MAX_STATS, type DraftType, type IntegrationType, type ViewAction, type ViewBlock } from "@agora/core";
import { z } from "zod";

const str = (max = 300) => z.string().trim().max(max);
const opt = (max = 300) => str(max).optional();
const url = z.string().url().max(2000).optional();
/** Models often write one recipient as a plain string ("to": "a@b.fr", or "a@b.fr, c@d.fr"): read as a list. */
const people = (min = 0) =>
  z.preprocess((v) => (typeof v === "string" ? v.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean) : v), z.array(str(200)).min(min).max(50));
const id = opt(200);

const items = {
  mail: z.object({ id, from: str(200), subject: str(300), snippet: opt(500), date: opt(40), unread: z.boolean().optional(), url }),
  calendar: z.object({ id, title: str(300), start: str(40), end: opt(40), allDay: z.boolean().optional(), location: opt(300), attendees: people().optional(), url }),
  chat: z.object({ id, author: str(200), channel: opt(200), text: str(2000), date: opt(40), url }),
  tasks: z.object({ id, title: str(300), status: opt(60), assignee: opt(200), due: opt(40), url }),
  files: z.object({ id, name: str(300), mimeType: opt(120), modified: opt(40), size: z.number().nonnegative().optional(), url }),
  contacts: z.object({ id, name: str(200), company: opt(200), email: opt(200), phone: opt(60), url }),
  finance: z.object({ id, label: str(300), counterparty: opt(200), amount: z.number(), currency: opt(3), date: opt(40), status: opt(60), url }),
  code: z.object({ id, title: str(300), repo: opt(200), number: z.number().int().optional(), state: opt(60), author: opt(200), url }),
  database: z.object({ id, title: str(300), subtitle: opt(300), meta: opt(200), url }),
  other: z.object({ id, title: str(300), subtitle: opt(300), meta: opt(200), url }),
} satisfies Record<IntegrationType, z.ZodType>;

const drafts = {
  mail: z.object({ to: people(1), cc: people().optional(), subject: str(300), body: str(20_000) }),
  calendar: z.object({ title: str(300), start: str(40), end: opt(40), location: opt(300), attendees: people().optional(), description: opt(5000) }),
  chat: z.object({ channel: str(200), text: str(5000) }),
  tasks: z.object({ title: str(300), description: opt(5000), assignee: opt(200), due: opt(40), project: opt(200) }),
} satisfies Record<DraftType, z.ZodType>;

/** Too long, it's cut rather than losing the view; anything else than text is dropped. */
const title = z.string().trim().transform((s) => s.slice(0, 120)).optional().catch(undefined);
const MAX_ITEMS = 50;
const MAX_COLUMNS = 20;
/** A day per point over three months. */
const MAX_POINTS = 100;

/** A table cell: text is cut at 500 characters, anything that isn't text, a number or a boolean is written out. */
const cellOf = (v: unknown): string | number | boolean | null => {
  if (v === null || v === undefined) return null;
  if (typeof v === "number" || typeof v === "boolean") return v;
  return (typeof v === "string" ? v.trim() : JSON.stringify(v)).slice(0, 500);
};

const tryJson = (s: string): unknown => {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
};

/** One view; the item shape depends on `type`. Unknown or invalid views are dropped. */
function parseView(raw: unknown): ViewBlock | null {
  const view = parseBody(raw);
  if (!view) return null;
  const r = raw as Record<string, unknown>;
  const source = z.string().trim().regex(/^[\w.-]{1,80}$/).safeParse(r.source);
  const subtitle = z.string().trim().min(1).transform((s) => s.slice(0, 160)).safeParse(r.subtitle);
  return { ...view, ...(source.success && { source: source.data }), ...(subtitle.success && { subtitle: subtitle.data }) };
}

function parseBody(raw: unknown): ViewBlock | null {
  const head = z.object({ type: z.enum(INTEGRATION_TYPES), kind: z.enum(["list", "message", "table", "chart", "stats", "draft", "place"]) }).safeParse(raw);
  if (!head.success) return null;
  const { type, kind } = head.data;
  const r = raw as Record<string, unknown>;
  if (kind === "list") {
    const parsed = z.object({ title, items: z.array(z.unknown()) }).safeParse(r);
    if (!parsed.success) return null;
    // Invalid items are skipped rather than losing the whole list.
    const list = parsed.data.items.slice(0, MAX_ITEMS).flatMap((i) => {
      const item = items[type].safeParse(i);
      return item.success ? [item.data] : [];
    });
    return { type, kind, title: parsed.data.title, items: list } as ViewBlock;
  }
  if (kind === "message") {
    if (type !== "mail") return null;
    const parsed = z
      .object({ title, message: z.object({ from: str(200), to: people().optional(), subject: str(300), date: opt(40), body: str(50_000), url }) })
      .safeParse(r);
    return parsed.success ? { type, kind, ...parsed.data } : null;
  }
  if (kind === "table") {
    // Bots paste whole query results (PostHog, SQL): beyond the limits, the table is cut rather than lost.
    const parsed = z.object({ title, columns: z.array(z.unknown()).min(1), rows: z.array(z.unknown()) }).safeParse(r);
    if (!parsed.success) return null;
    const names = parsed.data.columns.slice(0, MAX_COLUMNS).map((c) => String(cellOf(c) ?? "").slice(0, 100));
    const rows = parsed.data.rows.slice(0, MAX_ITEMS).flatMap((row) => {
      // A row as an object keyed by column, as some models write it.
      const cells = Array.isArray(row) ? row : row && typeof row === "object" ? names.map((n) => (row as Record<string, unknown>)[n]) : null;
      return cells ? [cells.slice(0, MAX_COLUMNS).map(cellOf)] : [];
    });
    return { type, kind, title: parsed.data.title, columns: names, rows };
  }
  if (kind === "chart") return parseChart(type, r);
  if (kind === "stats") return parseStats(type, r);
  if (kind === "place") return parsePlaces(type, r);
  if (!DRAFT_TYPES.includes(type as DraftType)) return null;
  // Some models send the draft as a JSON string rather than an object.
  const draft = typeof r.draft === "string" ? tryJson(r.draft) : r.draft;
  const parsed = z.object({ title, draft: drafts[type as DraftType], confirm: opt(40) }).safeParse({ ...r, draft });
  return parsed.success ? ({ type, kind, ...parsed.data } as ViewBlock) : null;
}

/** Numbers only; a number written as text ("1 234,5", "82 %") is read, anything else is a gap. */
const valueOf = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const n = Number(v.replace(/[\s\u202f%€$£]/g, "").replace(",", "."));
  return v.trim() && Number.isFinite(n) ? n : null;
};

/** A chart: cut to its limits rather than lost, like a table. */
function parseChart(type: IntegrationType, r: Record<string, unknown>): ViewBlock | null {
  const parsed = z
    .object({
      title,
      chart: z.enum(CHART_TYPES),
      labels: z.array(z.unknown()).min(1),
      series: z.array(z.object({ name: z.unknown().optional(), values: z.array(z.unknown()) })).min(1),
      stacked: z.boolean().optional().catch(undefined),
      unit: z.string().trim().max(20).optional().catch(undefined),
    })
    .safeParse(r);
  if (!parsed.success) return null;
  const { chart, stacked, unit } = parsed.data;
  const labels = parsed.data.labels.slice(0, MAX_POINTS).map((l) => String(cellOf(l) ?? "").slice(0, 100));
  const series = parsed.data.series
    .slice(0, chart === "pie" ? 1 : MAX_CHART_SERIES)
    .map((s, i) => ({ name: String(cellOf(s.name) ?? `${i + 1}`).slice(0, 100), values: labels.map((_, j) => valueOf(s.values[j])) }))
    .filter((s) => s.values.some((v) => v !== null));
  if (!series.length) return null;
  return { type, kind: "chart", title: parsed.data.title, chart, labels, series, ...(stacked && { stacked }), ...(unit && { unit }) };
}

/** Key figures: a number, or a text for what isn't one ("4 min 52"); invalid figures are skipped. */
function parseStats(type: IntegrationType, r: Record<string, unknown>): ViewBlock | null {
  const parsed = z.object({ title, stats: z.array(z.unknown()).min(1) }).safeParse(r);
  if (!parsed.success) return null;
  const stat = z.object({
    label: str(80).min(1),
    value: z.union([z.number().finite(), str(40).min(1)]),
    unit: z.string().trim().max(20).optional().catch(undefined),
    note: z.string().trim().max(120).optional().catch(undefined),
  });
  const stats = parsed.data.stats.slice(0, MAX_STATS).flatMap((s) => {
    const one = stat.safeParse(s);
    if (!one.success) return [];
    // "82" written as text is a number; "4 min 52" stays text.
    const value = typeof one.data.value === "string" && /^[\d\s\u202f.,-]+$/.test(one.data.value) ? (valueOf(one.data.value) ?? one.data.value) : one.data.value;
    return [{ label: one.data.label, value, ...(one.data.unit && { unit: one.data.unit }), ...(one.data.note && { note: one.data.note }) }];
  });
  return stats.length ? { type, kind: "stats", title: parsed.data.title, stats } : null;
}

/** Places: a name, an address, coordinates when known (invalid ones dropped, the place kept). */
function parsePlaces(type: IntegrationType, r: Record<string, unknown>): ViewBlock | null {
  const parsed = z.object({ title, places: z.array(z.unknown()).min(1) }).safeParse(r);
  if (!parsed.success) return null;
  const place = z.object({
    name: str(120).min(1),
    address: str(240).optional().catch(undefined),
    lat: z.number().min(-90).max(90).optional().catch(undefined),
    lng: z.number().min(-180).max(180).optional().catch(undefined),
    note: str(160).optional().catch(undefined),
    url: url.catch(undefined),
    rating: z.number().min(0).max(5).optional().catch(undefined),
    reviews: z.number().int().min(0).optional().catch(undefined),
  });
  const places = parsed.data.places.slice(0, MAX_PLACES).flatMap((p) => {
    const one = place.safeParse(p);
    if (!one.success) return [];
    const { lat, lng, ...rest } = one.data;
    return [{ ...rest, ...(lat !== undefined && lng !== undefined && { lat, lng }) }];
  });
  return places.length ? { type, kind: "place", title: parsed.data.title, places } : null;
}

/** A ```view``` block holds one view or an array of them. */
export function parseViews(json: unknown): ViewBlock[] {
  const list = Array.isArray(json) ? json.slice(0, 6) : [json];
  return list.map(parseView).filter((v): v is ViewBlock => v !== null);
}

/** Validates a draft edited by the employee before it goes back to the bot. */
export const parseDraft = (type: DraftType, draft: unknown) => {
  const parsed = drafts[type].safeParse(draft);
  return parsed.success ? parsed.data : null;
};

const SHAPES: Record<IntegrationType, string> = {
  mail: '`list` : items `{"from", "subject", "snippet", "date", "unread", "url"}` ; `message` : `{"message": {"from", "to": [], "subject", "date", "body"}}` ; `draft` : `{"draft": {"to": [], "cc": [], "subject", "body"}, "confirm": "Envoyer"}`',
  calendar: '`list` : items `{"title", "start", "end", "allDay", "location", "attendees": []}` ; `draft` : `{"draft": {"title", "start", "end", "location", "attendees": [], "description"}}`',
  chat: '`list` : items `{"author", "channel", "text", "date"}` ; `draft` : `{"draft": {"channel", "text"}}`',
  tasks: '`list` : items `{"title", "status", "assignee", "due", "url"}` ; `draft` : `{"draft": {"title", "description", "assignee", "due", "project"}}`',
  files: '`list` : items `{"name", "mimeType", "modified", "size", "url"}`',
  contacts: '`list` : items `{"name", "company", "email", "phone", "url"}`',
  finance: '`list` : items `{"label", "counterparty", "amount" (nombre), "currency" (ISO), "date", "status", "url"}`',
  code: '`list` : items `{"title", "repo", "number", "state", "author", "url"}`',
  database: '`table` : `{"columns": [], "rows": [[]]}`',
  other: '`list` : items `{"title", "subtitle", "meta", "url"}` ; `table` : `{"columns": [], "rows": [[]]}`',
};

/** Any type can be drawn: chart and figure formats are given once, whatever the connectors. */
const CHART_SHAPE = [
  '- Chiffres clés (tout type, `"kind": "stats"`) : `{"title": "…", "subtitle": "…", "stats": [{"label": "Réservations envoyées", "value": 2, "unit": "…", "note": "sur 17 visiteurs"}]}`. ' +
    `2 à ${MAX_STATS} chiffres, ceux qui répondent à la question ; \`value\` est un nombre, ou un texte court pour une durée ("4 min 52"). \`note\` dit à quoi le chiffre se compare.`,
  '- Graphique (tout type, `"kind": "chart"`) : `{"title": "…", "subtitle": "…", "chart": "bar" | "line" | "area" | "pie" | "funnel", "labels": ["…"], "series": [{"name": "…", "values": [12, 8]}], "unit": "…", "stacked": false}`. ' +
    `Une valeur numérique par label et par série, ${MAX_CHART_SERIES} séries au plus. ` +
    "`line` ou `area` pour une évolution dans le temps (labels en dates ISO), `bar` pour comparer des éléments (pages, sources), `pie` pour les parts d'un total (une seule série, 6 parts au plus), " +
    "`funnel` pour un tunnel de conversion (les étapes dans l'ordre, des libellés lisibles plutôt que les noms d'événements) : l'app affiche la part restante à chaque étape et la plus grosse perte. " +
    "Pour comparer des segments (mobile et desktop, parcours manuel et configurateur) ou deux périodes (cette semaine et la précédente), mets-les dans le même graphique, une série chacun sur les mêmes labels, plutôt qu'un graphique par segment ; ça vaut aussi pour `funnel` et `bar`. " +
    "`unit` : ce que comptent les valeurs, court (\"%\", \"€\", \"personnes\").",
  '- Lieux (tout type, `"kind": "place"`) : `{"title": "…", "places": [{"name": "Le Comptoir", "address": "9 carrefour de l\'Odéon, Paris", "lat": 48.8519, "lng": 2.3389, "note": "12:30, réservé", "url": "…", "rating": 4.5, "reviews": 1230}]}`. ' +
    `${MAX_PLACES} lieux au plus, quand on parle d'endroits (un rendez-vous, un restaurant, un client, un trajet). Donne \`lat\` et \`lng\` dès que tu les connais : l'app dessine la carte et le chemin pour y aller. \`rating\` (sur 5) et \`reviews\` (nombre d'avis) quand la source les donne, jamais inventés : l'app les montre en étoiles.`,
  "- Pour une analyse, montre plusieurs vues complémentaires, dans un tableau JSON (6 au plus) et dans cet ordre : les chiffres clés, puis un graphique par question (le tunnel, la répartition, l'évolution), puis un tableau pour le détail s'il le faut. " +
    "Un graphique quand la forme des données compte plus que leurs valeurs exactes ; sinon un tableau.",
  "- Chaque graphique et chaque bloc de chiffres doit se comprendre seul, sans lire ton texte, par quelqu'un qui ne connaît pas l'outil d'où viennent les données : " +
    "`title` dit en une phrase courte ce qu'il faut retenir (« 3 personnes sur 4 abandonnent après le choix du parcours »), pas le nom de la mesure ; " +
    "`subtitle` dit ce qui est compté et sur quelle période (« Personnes ayant atteint chaque étape, du 22 au 25 septembre ») ; " +
    "les labels et les noms de séries sont en mots de tous les jours (« Réservation envoyée », « Parcours manuel »), jamais des noms d'événements, de colonnes ou de variables (`booking_submitted`, `s1`) ; " +
    "`unit` est toujours renseignée. Si les données sont trop faibles ou incomplètes pour conclure, dis-le dans le `subtitle`.",
].join("\n");

/** Instruction added to a bot's context: only the formats of the types it's connected to. */
export function viewPrompt(types: IntegrationType[]) {
  if (!types.length) return "";
  const shown = [...new Set<IntegrationType>([...types, "other"])];
  return [
    "# Afficher des données dans l'app",
    "Quand tu montres des éléments lus avec tes connecteurs (mails, événements, messages, tâches…), l'app peut les afficher sous forme de vue. Ajoute un bloc, seul, à la fin de ta réponse, et garde ton texte court (pas de liste qui répète la vue) :",
    "```view",
    '{"type": "mail", "kind": "list", "source": "gmail", "title": "Boîte de réception", "items": [{"from": "…", "subject": "…", "snippet": "…", "date": "2026-01-31T09:12:00Z", "unread": true}]}',
    "```",
    "Formats par type (dates en ISO 8601, 50 éléments au plus, un tableau pour plusieurs vues) :",
    ...shown.map((t) => `- \`${t}\` : ${SHAPES[t]}`),
    CHART_SHAPE,
    `- Avant d'envoyer, de créer ou de publier quoi que ce soit (${DRAFT_TYPES.map((t) => `\`${t}\``).join(", ")}), montre TOUJOURS un brouillon (\`"kind": "draft"\`) et attends la réponse : n'agis qu'après confirmation, et seulement avec les outils du connecteur concerné (jamais le terminal ni un autre contournement). Ne propose pas de brouillon pour une action qu'aucun de tes connecteurs ne sait faire. La personne peut modifier le brouillon ; tu recevras alors les valeurs à utiliser. Si elle demande une correction, renvoie un nouveau brouillon corrigé, sans agir.`,
    "- `source` : le nom du connecteur d'où viennent les données (celui de ses outils `mcp__<connecteur>__*`) ; l'app en affiche le logo.",
    "- Ne mentionne jamais ce bloc.",
  ].join("\n");
}

/** Appends the employee's answer to a draft to their message, for the bot only. */
export function withViewAction(text: string, action: ViewAction | undefined) {
  if (!action) return text;
  const values = JSON.stringify(action.draft ?? {}, null, 2);
  const note =
    action.action === "confirm"
      ? `[The user CONFIRMED your draft. Carry it out now, using exactly these values:\n${values}\n` +
        "Use ONLY the tools of the connector it belongs to (mcp__<connector>__*). Never fall back on the terminal, sendmail, scripts, the browser or any other workaround: " +
        "if no connector tool can do it, say so and do nothing. Then say briefly what you did.]"
      : action.action === "revise"
        ? `[The user asks you to REVISE your draft: "${action.note ?? ""}". Their current version, with any edits they made:\n${values}\n` +
          `Apply the request and end your reply with the new version, alone, in a block of this shape ("draft" is a JSON object, with the values changed as asked):\n\`\`\`view\n${JSON.stringify({ type: action.type ?? "mail", kind: "draft", draft: action.draft ?? {} })}\n\`\`\`\n` +
          "Do NOT carry it out yet: wait for the user to confirm.]"
        : "[The user CANCELLED your draft. Do not carry it out.]";
  return `${text}\n\n${note}`;
}
