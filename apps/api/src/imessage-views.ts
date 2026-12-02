/**
 * What a bot's reply becomes in Messages (imessage.ts): bubbles of plain text, images and files, in the
 * order a phone reads them. Views are written out (a draft, a list, places) or drawn as an image
 * (charts, key figures, tables: imessage-images.ts); a draft, a choice or a form is answered by
 * replying « oui » or a number, read back here. Only what still can't travel gets the app's link.
 */
import { chartLabel, type DraftView, type ListView, type MailMessageView, type PlaceView, type ViewBlock } from "@agora/core";
import { defineMessages, tr, type Locale } from "./i18n";
import { MAX_IMESSAGE_TEXT, plainText } from "./imessage-text";
import type { Choices } from "./onboarding";
import type { Questions } from "./questions";

const messages = defineMessages({
  en: {
    mailDraft: "Email draft",
    eventDraft: "Event to create",
    chatDraft: (channel: string) => `Message to post in ${channel}`,
    taskDraft: "Task to create",
    to: "To",
    cc: "Cc",
    subject: "Subject",
    from: "From",
    when: "When",
    where: "Where",
    guests: "Guests",
    assignee: "Assignee",
    due: "Due",
    project: "Project",
    sendHint: "Reply « yes » to send it, or tell me what to change.",
    createHint: "Reply « yes » to create it, or tell me what to change.",
    question: (i: number, n: number, label: string) => `Question ${i} of ${n}: ${label}`,
    several: "Several answers possible: 1, 3",
    skip: "« skip » to leave it blank.",
    others: (n: number) => `… and ${n} more`,
  },
  fr: {
    mailDraft: "Brouillon de mail",
    eventDraft: "Événement à créer",
    chatDraft: (channel: string) => `Message à poster dans ${channel}`,
    taskDraft: "Tâche à créer",
    to: "À",
    cc: "Cc",
    subject: "Objet",
    from: "De",
    when: "Quand",
    where: "Où",
    guests: "Invités",
    assignee: "Assignée à",
    due: "Échéance",
    project: "Projet",
    sendHint: "Réponds « oui » pour l'envoyer, ou dis-moi quoi changer.",
    createHint: "Réponds « oui » pour le créer, ou dis-moi quoi changer.",
    question: (i: number, n: number, label: string) => `Question ${i} sur ${n} : ${label}`,
    several: "Plusieurs réponses possibles : 1, 3",
    skip: "« passer » pour la laisser vide.",
    others: (n: number) => `… et ${n} autres`,
  },
});

/** A bubble: text, a view drawn as an image, or a file the bot sent. */
export type Part = { kind: "text"; text: string } | { kind: "image"; view: ViewBlock } | { kind: "file"; id: string; name: string; mime: string };

/** Items a list shows in a bubble; past that, the rest is in the app. */
const MAX_LIST_ITEMS = 10;
/** Files bigger than this stay in the app: Messages refuses them. */
export const MAX_OUTBOUND_FILE = 95 * 1024 * 1024;

/** Views drawn rather than written: their shape is the point. */
const drawn = (v: ViewBlock) => v.kind === "chart" || v.kind === "stats" || v.kind === "table";

/** Rows and columns an image of a view shows (imessage-images.ts). */
export const MAX_IMAGE_ROWS = 12;
export const MAX_IMAGE_COLUMNS = 4;

/** True when the image leaves part of the view out: the app's link goes with it. */
export function imageLeavesOut(view: ViewBlock) {
  if (view.kind === "table") return view.rows.length > MAX_IMAGE_ROWS || view.columns.length > MAX_IMAGE_COLUMNS;
  if (view.kind === "chart") return !["line", "area", "pie"].includes(view.chart) && view.labels.length > MAX_IMAGE_ROWS;
  return false;
}

/** "google-calendar" → "Google Calendar": the connector as a person would name it. */
const serverName = (source: string) => source.replace(/[-_]+/g, " ").replace(/(^|\s)\S/g, (c) => c.toUpperCase());

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();

const cut = (s: string, max = MAX_IMESSAGE_TEXT) => (s.length > max ? `${s.slice(0, max).trimEnd()}…` : s);
const when = (iso: string | undefined, locale: Locale) => (iso ? chartLabel(iso, locale) : "");
const lines = (...l: (string | number | false | null | undefined)[]) => l.filter(Boolean).join("\n");

/* ---------- Views as text ---------- */

/** A draft: what it is and its fields, then its content in a bubble of its own. */
export function draftBubbles(view: DraftView & { source?: string }, locale: Locale) {
  const t = tr(messages, locale);
  const from = view.source ? ` (${serverName(view.source)})` : "";
  if (view.type === "mail") {
    const d = view.draft;
    return [lines(`${t.mailDraft}${from}`, `${t.to} : ${d.to.join(", ")}`, d.cc?.length && `${t.cc} : ${d.cc.join(", ")}`, `${t.subject} : ${d.subject}`), cut(d.body)];
  }
  if (view.type === "calendar") {
    const d = view.draft;
    const span = [when(d.start, locale), d.end && when(d.end, locale)].filter(Boolean).join(" – ");
    const head = lines(`${t.eventDraft}${from}`, d.title, `${t.when} : ${span}`, d.location && `${t.where} : ${d.location}`, d.attendees?.length && `${t.guests} : ${d.attendees.join(", ")}`);
    return d.description ? [head, cut(d.description)] : [head];
  }
  if (view.type === "chat") return [`${t.chatDraft(view.draft.channel)}${from}`, cut(view.draft.text)];
  const d = view.draft;
  const head = lines(`${t.taskDraft}${from}`, d.title, d.assignee && `${t.assignee} : ${d.assignee}`, d.due && `${t.due} : ${when(d.due, locale)}`, d.project && `${t.project} : ${d.project}`);
  return d.description ? [head, cut(d.description)] : [head];
}

export const draftHint = (view: DraftView, locale: Locale) => {
  const t = tr(messages, locale);
  return view.type === "mail" || view.type === "chat" ? t.sendHint : t.createHint;
};

function itemLine(view: ListView, item: ListView["items"][number], locale: Locale): string {
  const money = (amount: number, currency?: string) => {
    try {
      return new Intl.NumberFormat(locale, currency ? { style: "currency", currency } : {}).format(amount);
    } catch {
      return `${amount} ${currency ?? ""}`.trim();
    }
  };
  const i = item as Record<string, unknown> & { title?: string };
  switch (view.type) {
    case "mail":
      return `${i.from} — ${i.subject}`;
    case "calendar":
      return [when(i.start as string, locale), i.title, i.location].filter(Boolean).join(" — ");
    case "chat":
      return `${i.author}${i.channel ? ` (${i.channel})` : ""} : ${i.text}`;
    case "tasks": {
      const meta = [i.status, i.assignee, i.due && when(i.due as string, locale)].filter(Boolean).join(", ");
      return meta ? `${i.title} (${meta})` : i.title!;
    }
    case "files":
      return i.name as string;
    case "contacts":
      return [i.name, i.company, i.email, i.phone].filter(Boolean).join(", ");
    case "finance":
      return [i.label, i.counterparty, money(i.amount as number, i.currency as string | undefined), i.date && when(i.date as string, locale)].filter(Boolean).join(" — ");
    case "code":
      return [i.repo, i.number !== undefined ? `#${i.number}` : null, i.title, i.state && `(${i.state})`].filter(Boolean).join(" ");
    default:
      return [i.title, i.subtitle, i.meta].filter(Boolean).join(" — ");
  }
}

/** A view written out, or null when it's drawn (or a draft, written by draftBubbles). */
export function viewText(view: ViewBlock, locale: Locale): { text: string; more: boolean } | null {
  const t = tr(messages, locale);
  if (view.kind === "list") {
    const items = view.items as ListView["items"];
    const shown = items.slice(0, MAX_LIST_ITEMS).map((item) => `• ${itemLine(view, item, locale)}`);
    const rest = items.length - shown.length;
    return { text: lines(view.title, ...shown, rest > 0 && t.others(rest)), more: rest > 0 };
  }
  if (view.kind === "message") {
    const m = (view as MailMessageView).message;
    const head = lines(`${t.from} : ${m.from}`, m.to?.length && `${t.to} : ${m.to.join(", ")}`, `${t.subject} : ${m.subject}`, m.date && when(m.date, locale));
    const body = plainText(m.body);
    return { text: cut(`${head}\n\n${body}`), more: head.length + body.length + 2 > MAX_IMESSAGE_TEXT };
  }
  if (view.kind === "place") {
    const places = (view as PlaceView).places.map((p) => {
      // Apple Maps: Messages shows the map and opens Plans on a tap.
      const q = new URLSearchParams({ q: p.name, ...(p.lat !== undefined && p.lng !== undefined ? { ll: `${p.lat},${p.lng}` } : p.address ? { address: p.address } : {}) });
      return lines(p.name, p.address, p.note, `https://maps.apple.com/?${q}`);
    });
    return { text: lines(view.title, places.join("\n\n")), more: false };
  }
  return null;
}

/* ---------- Questions and choices ---------- */

/** One question of a form, its options numbered: the person answers with the number. */
export function questionText(questions: Questions, index: number, locale: Locale) {
  const t = tr(messages, locale);
  const q = questions.questions[index]!;
  const n = questions.questions.length;
  const options = q.options.map((o, i) => lines(`${i + 1}. ${o.label}`, o.description)).join("\n\n");
  const footer = [q.type === "multi" && t.several, !q.required && t.skip].filter(Boolean).join(" ");
  return [n > 1 ? t.question(index + 1, n, q.label) : q.label, q.hint, options, footer].filter(Boolean).join("\n\n");
}

export const choicesText = (choices: Choices) =>
  [choices.question, choices.hint, choices.options.map((o, i) => lines(`${i + 1}. ${o.label}`, o.description)).join("\n\n")].filter(Boolean).join("\n\n");

/**
 * The options a reply picks: numbers (« 2 », « 1, 3 », « 1 et 3 ») or an option's label as written.
 * Null when it's neither: a free answer. A single choice takes one number only.
 */
export function pickedOptions(text: string, options: { label: string }[], multi: boolean): string[] | null {
  const folded = fold(text).replace(/[.!]+$/, "");
  if (/^\d+(\s*(,|;|et|and|\s)\s*\d+)*$/.test(folded)) {
    const picked = [...new Set(folded.match(/\d+/g)!.map(Number))];
    if ((!multi && picked.length > 1) || picked.some((i) => i < 1 || i > options.length)) return null;
    return picked.map((i) => options[i - 1]!.label);
  }
  const named = options.find((o) => fold(o.label) === folded);
  return named ? [named.label] : null;
}

/** « oui », « ok vas-y », « envoie-le 👍 »: the whole reply says yes, nothing else. */
export const saysYes = (text: string) =>
  /^((oui|ouais|yes|yep|yup|ok|okay|go|vas[- ]?y|envoie([- ]?(le|la|les))?|cree([- ]?(le|la))?|c'?est bon|parfait|valide|confirme|d'?accord|dac|top|nickel|👍|✅)[\s,.!]*)+$/u.test(fold(text));

export const saysNo = (text: string) => /^(non|no|annule|cancel|laisse tomber|stop|n'?envoie pas)[\s.!]*$/.test(fold(text));

export const saysSkip = (text: string) => /^(passer|passe|skip|aucun|aucune|-)[\s.!]*$/.test(fold(text));

/** The answers to a form, as the app's form sends them. */
export const formAnswer = (questions: Questions, answers: string[][]) =>
  questions.questions
    .map((q, i) => (answers[i]?.length ? `**${q.label}**\n${answers[i]!.join(", ")}` : null))
    .filter(Boolean)
    .join("\n\n");

/* ---------- The reply ---------- */

type Attachment = { id: string; name: string; mime: string; size?: number };

/** Message data the app shows and a phone can't: the app's link goes with them. */
const APP_ONLY = ["previews", "codeSessions", "mcpRequest", "skillRequest", "botRequest", "tasks", "routines", "approvals"];

const present = (value: unknown) => (Array.isArray(value) ? value.length > 0 : value != null);

/** Images and videos travel as they are; any other file is opened in the app. */
export const sendable = (a: Attachment) => /^(image|video)\//.test(a.mime) && (a.size ?? 0) <= MAX_OUTBOUND_FILE;

/**
 * A bot's reply as bubbles: its text, its views (written, or drawn), its images and videos, then
 * what it waits for (a draft, a choice, the first question of a form), last so it's what the phone
 * shows. The app's link only for what can't travel.
 */
export function imessageParts(text: string, data: Record<string, unknown> | null | undefined, opts: { link: string; more: string; locale: Locale }): Part[] {
  const { locale } = opts;
  let body = plainText(text);
  let more = body.length > MAX_IMESSAGE_TEXT || APP_ONLY.some((key) => present(data?.[key]));
  body = cut(body);

  const views = (Array.isArray(data?.views) ? data.views : []) as ViewBlock[];
  const drafts = views.filter((v): v is DraftView & { source?: string } => v.kind === "draft");
  const shown: Part[] = [];
  for (const v of views) {
    if (v.kind === "draft") continue;
    if (drawn(v)) {
      shown.push({ kind: "image", view: v });
      more ||= imageLeavesOut(v);
      continue;
    }
    const written = viewText(v, locale);
    if (written) {
      shown.push({ kind: "text", text: written.text });
      more ||= written.more;
    }
  }
  const files = ((Array.isArray(data?.attachments) ? data.attachments : []) as Attachment[]).filter((a) => {
    if (sendable(a)) return true;
    more = true;
    return false;
  });
  shown.push(...files.map((a) => ({ kind: "file" as const, id: a.id, name: a.name, mime: a.mime })));

  // What the bot waits for: last.
  const waiting: Part[] = [];
  if (drafts.length) {
    for (const d of drafts) waiting.push(...draftBubbles(d, locale).map((t) => ({ kind: "text" as const, text: t })));
    // Its text asks the question (« Je t'envoie ça ? »): after the draft, with how to answer.
    waiting.push({ kind: "text", text: [body, draftHint(drafts.at(-1)!, locale)].filter(Boolean).join(" ") });
    body = "";
  } else if (data?.questions) {
    waiting.push({ kind: "text", text: questionText(data.questions as Questions, 0, locale) });
  } else if (data?.choices) {
    waiting.push({ kind: "text", text: choicesText(data.choices as Choices) });
  }

  const link: Part[] = more ? [{ kind: "text", text: `${opts.more} ${opts.link}` }] : [];
  return [...(body ? [{ kind: "text" as const, text: body }] : []), ...shown, ...link, ...waiting];
}

/** A short name for a view drawn as an image (its file name in Messages). */
export const viewName = (view: ViewBlock) => (view.title ?? view.kind).replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 60) || view.kind;
