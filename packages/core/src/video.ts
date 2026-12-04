/**
 * The video editor's shared vocabulary.
 *
 * A bot that builds a video from a source (HTML scenes, a composition) sends, next to the MP4, a
 * manifest `<same name>.video.json`: what the editor shows on its timeline (scenes, on-screen texts,
 * the voice's transcript), which video it is a version or a format of, and what can change from one
 * video to the next (a template's variables). Without one (a video someone uploaded, an older one),
 * the editor works from the file alone: its detected shots.
 *
 * A message written in the editor points at a moment of a video (`VideoRef`): a time or a range, a
 * zone drawn on the frame, the format in front. The bot reads it as a line above the message.
 */

export type VideoScene = { name: string; start: number; end: number };
export type VideoText = { start: number; end: number; text: string };
export type VideoVariable = { key: string; label: string; value: string };

export type VideoManifest = {
  /** Same for every version and format of one video. */
  id: string;
  title?: string;
  version?: number;
  /** "16:9", "9:16", "1:1", "4:5" or "1080x1350". */
  format?: string;
  width?: number;
  height?: number;
  fps?: number;
  /** Where the bot keeps what it renders from (a folder): it starts again from there. */
  source?: string;
  scenes?: VideoScene[];
  texts?: VideoText[];
  transcript?: VideoText[];
  variables?: VideoVariable[];
};

/** A zone drawn on the frame, as fractions of its width and height (0 to 1). */
export type VideoZone = { x: number; y: number; w: number; h: number };

export type VideoRef = {
  attachmentId: string;
  /** Seconds. */
  start: number;
  /** A range when set. */
  end?: number;
  zone?: VideoZone;
  format?: string;
  /** About the whole video, not a moment of it (a format to add, a rebuild). */
  whole?: boolean;
};

/** As the message keeps it: with the file's name, for the line in the thread. */
export type StoredVideoRef = VideoRef & { name: string };

export type TemplateRef = { id: string; name: string };

export const MANIFEST_SUFFIX = ".video.json";

export const isManifestName = (name: string) => name.toLowerCase().endsWith(MANIFEST_SUFFIX);

/** "launch.mp4" → "launch". */
export const videoBaseName = (name: string) => name.replace(/\.[^./]+$/, "");

/** The manifest sent with a video, among the files of the same message. */
export function manifestFileFor<T extends { name: string }>(video: { name: string }, files: T[]): T | undefined {
  const base = videoBaseName(video.name).toLowerCase();
  return files.find((f) => isManifestName(f.name) && f.name.slice(0, -MANIFEST_SUFFIX.length).toLowerCase() === base);
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown, max = 500) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

function spans<T>(v: unknown, map: (o: Record<string, unknown>) => T | null, max = 400): T[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.slice(0, max).flatMap((o) => (o && typeof o === "object" ? [map(o as Record<string, unknown>)].filter((x): x is T => !!x) : []));
  return out.length ? out : undefined;
}

const timed = (o: Record<string, unknown>) => {
  const start = num(o.start);
  const end = num(o.end);
  return start !== undefined && end !== undefined && end > start && start >= 0 ? { start, end } : null;
};

/** A manifest as a bot wrote it, kept to what the editor understands; null if it isn't one. */
export function parseManifest(raw: unknown): VideoManifest | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const id = str(o.id, 120);
  if (!id) return null;
  const scenes = spans(o.scenes, (s) => {
    const t = timed(s);
    const name = str(s.name, 80);
    return t && name ? { name, ...t } : null;
  });
  const text = (s: Record<string, unknown>) => {
    const t = timed(s);
    const value = str(s.text, 1000);
    return t && value ? { ...t, text: value } : null;
  };
  const variables = spans(
    o.variables,
    (v) => {
      const key = str(v.key, 60);
      const label = str(v.label, 80) ?? key;
      const value = typeof v.value === "string" ? v.value.slice(0, 500) : undefined;
      return key && label && value !== undefined ? { key, label, value } : null;
    },
    40,
  );
  const version = num(o.version);
  return {
    id,
    ...(str(o.title, 160) && { title: str(o.title, 160) }),
    ...(version !== undefined && version > 0 && { version: Math.floor(version) }),
    ...(str(o.format, 20) && { format: str(o.format, 20) }),
    ...(num(o.width) && { width: num(o.width) }),
    ...(num(o.height) && { height: num(o.height) }),
    ...(num(o.fps) && { fps: num(o.fps) }),
    ...(str(o.source, 1000) && { source: str(o.source, 1000) }),
    ...(scenes && { scenes }),
    ...(spans(o.texts, text) && { texts: spans(o.texts, text) }),
    ...(spans(o.transcript, text) && { transcript: spans(o.transcript, text) }),
    ...(variables && { variables }),
  };
}

/** A ratio as people write it: 1920×1080 → "16:9", 1080×1350 → "4:5", otherwise "1280x720". */
export function formatOf(width: number, height: number): string {
  if (!width || !height) return "16:9";
  const known: [string, number][] = [
    ["16:9", 16 / 9],
    ["9:16", 9 / 16],
    ["1:1", 1],
    ["4:5", 4 / 5],
    ["4:3", 4 / 3],
    ["3:4", 3 / 4],
    ["21:9", 21 / 9],
  ];
  const r = width / height;
  const hit = known.find(([, k]) => Math.abs(k - r) < 0.02);
  return hit ? hit[0] : `${width}x${height}`;
}

/** Width over height of a format ("16:9", "1080x1350"). */
export function formatRatio(format: string): number {
  const m = /^(\d+(?:\.\d+)?)\s*[:x×]\s*(\d+(?:\.\d+)?)$/.exec(format.trim());
  return m ? Number(m[1]) / Number(m[2]) : 16 / 9;
}

/** The sizes a format can be added in, with what they are for. */
export const VIDEO_FORMATS = [
  { format: "9:16", width: 1080, height: 1920 },
  { format: "1:1", width: 1080, height: 1080 },
  { format: "4:5", width: 1080, height: 1350 },
  { format: "16:9", width: 1920, height: 1080 },
] as const;

/** 33.3 s at 60 fps → "00:33:18" (minutes, seconds, frames); past an hour, hours first. */
export function timecode(seconds: number, fps = 60): string {
  const s = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const whole = Math.floor(s);
  const frames = Math.min(Math.round((s - whole) * fps), Math.max(0, Math.round(fps) - 1));
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(whole / 3600);
  const mm = Math.floor((whole % 3600) / 60);
  const body = `${pad(mm)}:${pad(whole % 60)}:${pad(frames)}`;
  return h ? `${pad(h)}:${body}` : body;
}

/** 83 → "1:23". */
export function shortClock(seconds: number): string {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/**
 * The line the bot reads above a message written in the editor (English, like the other notes
 * of the prompt): which video, which moment, the zone and the format.
 */
export function videoRefNote(ref: StoredVideoRef, info: { manifest?: VideoManifest | null; path?: string | null } = {}): string {
  const m = info.manifest;
  const fps = m?.fps ?? 60;
  const when = ref.whole ? "about the whole video" : ref.end !== undefined ? `from ${timecode(ref.start, fps)} to ${timecode(ref.end, fps)} (mm:ss:frames)` : `at ${timecode(ref.start, fps)} (mm:ss:frames)`;
  const parts = [
    `[The user is writing about the video « ${m?.title ?? ref.name} » (file ${ref.name}${m?.version ? `, version ${m.version}` : ""}), ${when}.`,
  ];
  if (ref.zone) parts.push(`They drew a zone on the frame: x ${pct(ref.zone.x)} to ${pct(ref.zone.x + ref.zone.w)}, y ${pct(ref.zone.y)} to ${pct(ref.zone.y + ref.zone.h)} of the image (the attached image shows it).`);
  if (ref.format) parts.push(`Format in front: ${ref.format}; apply the change to this format only unless they say otherwise.`);
  if (m?.scenes?.length && !ref.whole) {
    const end = ref.end ?? ref.start;
    const touched = m.scenes.filter((s) => s.start < Math.max(end, ref.start + 0.001) && s.end > ref.start).map((s) => s.name);
    if (touched.length) parts.push(`Scene(s): ${touched.join(", ")}.`);
  }
  if (m?.source) parts.push(`You render it from ${m.source}.`);
  else if (info.path) parts.push(`The file is at ${info.path}.`);
  parts.push(
    "Rework only what this concerns and render a new version: send the MP4 with its manifest (same id, version + 1), as your instructions on videos say.]",
  );
  return parts.join(" ");
}

/** The line the bot reads when a message starts from a template. */
export function templateNote(t: { name: string; manifest: VideoManifest | null; variables: (VideoVariable & { variable: boolean })[]; sourceName: string; sourcePath?: string | null }): string {
  const vars = t.variables.filter((v) => v.variable);
  const fixed = t.variables.filter((v) => !v.variable);
  return [
    `[Start from the video template « ${t.name} », made from the video ${t.sourceName}${t.manifest?.source ? ` (rendered from ${t.manifest.source})` : t.sourcePath ? ` (file ${t.sourcePath})` : ""}.`,
    vars.length ? `What changes from one video to the next, with the template's values: ${vars.map((v) => `${v.label} = « ${v.value} »`).join("; ")}.` : "",
    fixed.length ? `Keep as they are: ${fixed.map((v) => v.label).join(", ")}.` : "",
    "Keep the rhythm, camera moves and typography. Fill the values from the user's message; ask only for what you cannot deduce (a questions block). Then render the new video right away, with its own manifest (a new id).]",
  ]
    .filter(Boolean)
    .join(" ");
}
