/**
 * The video editor, server side: a message written in it points at a moment of a video, or starts
 * from a template; the bot reads both as notes above the message (@agora/core video.ts).
 */
import { manifestFileFor, parseManifest, templateNote, videoRefNote, type StoredVideoRef, type TemplateRef, type VideoManifest } from "@agora/core";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "./db";

const { attachment, message, videoTemplate } = schema;

type Row = typeof attachment.$inferSelect;

/** The manifest sent with this video (same message, `<name>.video.json`), if it was. */
export async function manifestOf(video: Pick<Row, "id" | "name" | "conversationId">): Promise<VideoManifest | null> {
  const [msg] = await db
    .select({ data: message.data })
    .from(message)
    .where(and(eq(message.conversationId, video.conversationId), sql`${message.data}->'attachments' @> ${JSON.stringify([{ id: video.id }])}::jsonb`))
    .limit(1);
  const files = ((msg?.data as { attachments?: { id: string; name: string }[] } | null)?.attachments ?? []).filter((f) => f.id !== video.id);
  const file = manifestFileFor(video, files);
  if (!file) return null;
  const [row] = await db.select().from(attachment).where(eq(attachment.id, file.id));
  if (!row) return null;
  try {
    return parseManifest(JSON.parse(await Bun.file(row.path).text()));
  } catch {
    return null;
  }
}

/** A video of this conversation the editor may point at. */
export async function conversationVideo(conversationId: string, attachmentId: string) {
  const [row] = await db
    .select()
    .from(attachment)
    .where(and(eq(attachment.id, attachmentId), eq(attachment.conversationId, conversationId)));
  return row ?? null;
}

/** The notes the bot reads above a message written in the editor or from a template. */
export async function withVideoContext(text: string, conversationId: string, data: { video?: StoredVideoRef; template?: TemplateRef } | null | undefined) {
  const notes: string[] = [];
  if (data?.video) {
    const row = await conversationVideo(conversationId, data.video.attachmentId);
    const manifest = row ? await manifestOf(row) : null;
    notes.push(videoRefNote(data.video, { manifest, path: row?.path }));
  }
  if (data?.template) {
    const [t] = await db.select().from(videoTemplate).where(eq(videoTemplate.id, data.template.id));
    if (t) {
      const [source] = t.attachmentId ? await db.select({ path: attachment.path }).from(attachment).where(eq(attachment.id, t.attachmentId)) : [];
      notes.push(templateNote({ name: t.name, manifest: t.manifest ?? null, variables: t.variables, sourceName: t.sourceName, sourcePath: source?.path ?? t.sourcePath }));
    }
  }
  return notes.length ? `${notes.join("\n")}\n\n${text}` : text;
}

/** How bots send a video the editor can work with (part of the media prompt). */
export const VIDEO_PROMPT = [
  "# Videos",
  "When you send a video you built from a source (HTML scenes, a composition, a project you render), send next to the MP4 a manifest named exactly like it with `.video.json` instead of `.mp4` (`launch.mp4` → `launch.video.json`), written in the same place and sent with its own `MEDIA:` line. The app's video editor reads it. JSON fields:",
  '- `id`: the same for every version and format of this video (e.g. "etouch-access"); `version`: 1, then +1 at each new render; `title`.',
  '- `format` ("16:9", "9:16", "1:1", "4:5"), `width`, `height`, `fps`; `source`: the absolute folder you render it from.',
  '- `scenes`: [{ "name", "start", "end" }] in seconds; `texts`: the on-screen texts [{ "start", "end", "text" }]; `transcript`: what the voice says, one sentence per entry [{ "start", "end", "text" }], only if there is a voice.',
  '- `variables`: what would change for another client or language [{ "key", "label", "value" }] (language, client name, sender, captions…).',
  "Several formats of one video: one MP4 and one manifest per format, same `id` and `version`. A message may start with a note about a moment of a video (time in mm:ss:frames, a zone drawn on the frame, a format) or about a template: rework only what it points at, render a new version and send it with its manifest.",
].join("\n");
