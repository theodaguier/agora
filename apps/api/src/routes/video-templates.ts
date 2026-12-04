import { desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { loadConversation } from "../conversations";
import { db, schema } from "../db";
import { requireUser, type AppEnv } from "../middleware";
import { conversationVideo, manifestOf } from "../video";

const { videoTemplate, user } = schema;

/** As the library shows it. */
const dto = (t: typeof videoTemplate.$inferSelect, me: { id: string; role?: string | null }, author: string | null) => ({
  id: t.id,
  name: t.name,
  sourceName: t.sourceName,
  title: t.manifest?.title ?? null,
  conversationId: t.conversationId,
  attachmentId: t.attachmentId,
  variables: t.variables,
  formats: t.formats,
  duration: t.duration,
  poster: t.poster,
  createdAt: t.createdAt.toISOString(),
  author,
  canDelete: t.createdBy === me.id || me.role === "admin",
});

const createBody = z.object({
  name: z.string().trim().min(1).max(120),
  conversationId: z.string().min(1).max(100),
  attachmentId: z.string().min(1).max(100),
  variables: z
    .array(z.object({ key: z.string().trim().min(1).max(60), label: z.string().trim().min(1).max(80), value: z.string().max(500), variable: z.boolean() }))
    .max(40)
    .default([]),
  formats: z.array(z.string().trim().min(1).max(20)).max(10).default([]),
  duration: z.number().min(0).max(24 * 3600).default(0),
  /** A frame of the video, a JPEG data URL. */
  poster: z
    .string()
    .max(400_000)
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/)
    .optional(),
});

/** The video templates: every member sees them, a message can start from one. */
export const videoTemplates = new Hono<AppEnv>()
  .use(requireUser)
  .get("/", async (c) => {
    const me = c.get("user");
    const rows = await db
      .select({ t: videoTemplate, author: user.name })
      .from(videoTemplate)
      .leftJoin(user, eq(user.id, videoTemplate.createdBy))
      .orderBy(desc(videoTemplate.createdAt))
      .limit(200);
    return c.json(rows.map((r) => dto(r.t, me, r.author)));
  })
  /** Made from a video of a conversation you are in. */
  .post("/", async (c) => {
    const body = createBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid" }, 400);
    const me = c.get("user");
    const conv = await loadConversation(me.id, body.data.conversationId);
    if (!conv) return c.json({ error: "not_found" }, 404);
    const video = await conversationVideo(body.data.conversationId, body.data.attachmentId);
    if (!video) return c.json({ error: "unknown_attachment" }, 400);
    const manifest = await manifestOf(video);
    const [row] = await db
      .insert(videoTemplate)
      .values({
        id: crypto.randomUUID(),
        name: body.data.name,
        createdBy: me.id,
        conversationId: body.data.conversationId,
        attachmentId: video.id,
        sourceName: video.name,
        sourcePath: video.path,
        manifest,
        variables: body.data.variables,
        formats: body.data.formats,
        duration: body.data.duration,
        poster: body.data.poster ?? null,
      })
      .returning();
    return c.json(dto(row!, me, me.name), 201);
  })
  .delete("/:id", async (c) => {
    const me = c.get("user");
    const [row] = await db.select().from(videoTemplate).where(eq(videoTemplate.id, c.req.param("id")));
    if (!row) return c.json({ error: "not_found" }, 404);
    if (row.createdBy !== me.id && me.role !== "admin") return c.json({ error: "forbidden" }, 403);
    await db.delete(videoTemplate).where(eq(videoTemplate.id, row.id));
    return c.body(null, 204);
  });
