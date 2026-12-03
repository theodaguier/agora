import { getOrg, invalidateOrg, ORG_AVATAR_ID, orgAvatarUrl, saveOrg, userLocale } from "../org";
import { imessageShareLink, imessageState, isPendingCode, newImessageCode, SHARED_CODE_TTL_MS } from "../imessage";
import { imessageLinkMail, mailEnabled, sendMail } from "../mail";
import { readAvatar } from "../profile";
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { UI_MODES } from "@agora/core";
import { blockedModels } from "../models";
import { Hono } from "hono";
import { z } from "zod";
import { createProfile, HermesError } from "../hermes-admin";
import { syncSessionSearch } from "../session-search";
import { COMPANY_MEMORY_KEY, COMPANY_MEMORY_MAX, companyMemory } from "../company";
import { db, schema } from "../db";
import { IntegrationError, listIntegrations, removeIntegration, saveIntegration } from "../app-integrations";
import { forgetRepos } from "../code-git";
import { githubAppState, removeGithubApp } from "../github-app";
import { clearBrandLogos } from "../brand-logos";
import { createInvitation, InvitationError, resendInvitation } from "../invitations";
import { modelOptions } from "../hermes";
import { CLAUDE_CODE_PROVIDER, claudeCodeModels } from "../claude-code";
import { CODEX_PROVIDER, codexModels } from "../codex";
import { env } from "../env";
import { requireAdmin, requireUser, type AppEnv } from "../middleware";
import { forgetMembers, publishToUser } from "../events";
import { errors } from "../errors.messages";
import { defineMessages, tr } from "../i18n";
import { assignMailbox, MAILBOX } from "../mail-inbound";

const messages = defineMessages({
  en: {
    invalidEmail: "Invalid email address.",
    emptyTitle: "The profile role can't be empty.",
    ownAdminRights: "You can't remove your own admin rights.",
    ownAccount: "You can't delete your own account.",
    reservedProfile: "This profile name is reserved.",
    profileInUse: "An agent already uses this profile.",
    mailboxInUse: "Another agent already has this address.",
    ownInterface: "Admins choose their own interface, in their settings.",
  },
  fr: {
    invalidEmail: "Adresse email invalide.",
    emptyTitle: "Le rôle du profil ne peut pas être vide.",
    ownAdminRights: "Tu ne peux pas retirer tes propres droits d'admin.",
    ownAccount: "Tu ne peux pas supprimer ton propre compte.",
    reservedProfile: "Ce nom de profil est réservé.",
    profileInUse: "Un agent utilise déjà ce profil.",
    mailboxInUse: "Un autre agent a déjà cette adresse.",
    ownInterface: "Les admins choisissent leur interface eux-mêmes, dans leurs réglages.",
  },
});

const { agent, agentAccess, conversationMember, invitation, modelBlock, setting, user } = schema;

const shapes = ["bean", "pill", "triangle", "shield", "circle", "cloud", "drop"] as const;

const agentInput = z.object({
  name: z.string().trim().min(1).max(60),
  hermesProfile: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
  avatarShape: z.enum(shapes),
  avatarColor: z.string().regex(/^#[0-9a-f]{6}$/i),
});

export const admin = new Hono<AppEnv>()
  .use(requireUser, requireAdmin)

  .get("/users", async (c) => {
    const [users, access] = await Promise.all([
      db
        .select({
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          uiMode: user.uiMode,
          defaultModel: user.defaultModel,
          image: user.image,
          username: user.username,
          title: user.title,
          createdAt: user.createdAt,
          twoFactorEnabled: user.twoFactorEnabled,
        })
        .from(user)
        .orderBy(user.createdAt),
      db.select().from(agentAccess),
    ]);
    return c.json(
      users.map((u) => ({ ...u, twoFactorEnabled: !!u.twoFactorEnabled, agents: access.filter((a) => a.userId === u.id).map((a) => a.agentId) })),
    );
  })

  /** Invitations not yet accepted (including expired ones, so they can be resent). */
  .get("/invitations", async (c) => {
    const rows = await db
      .select({
        id: invitation.id,
        email: invitation.email,
        role: invitation.role,
        uiMode: invitation.uiMode,
        expiresAt: invitation.expiresAt,
        createdAt: invitation.createdAt,
      })
      .from(invitation)
      .where(isNull(invitation.acceptedAt))
      .orderBy(desc(invitation.createdAt));
    return c.json(rows);
  })

  /** The account is created by the invitee themselves, by following the link received by email. */
  .post("/invitations", async (c) => {
    const body = z
      .object({ email: z.string().trim().email(), role: z.enum(["admin", "user"]).default("user"), uiMode: z.enum(UI_MODES).default("full") })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: tr(messages).invalidEmail }, 400);
    try {
      return c.json(await createInvitation(body.data, c.get("user")), 201);
    } catch (err) {
      if (err instanceof InvitationError) return c.json({ error: err.message }, err.status);
      throw err;
    }
  })

  .post("/invitations/:id/resend", async (c) => {
    try {
      return c.json(await resendInvitation(c.req.param("id"), c.get("user")));
    } catch (err) {
      if (err instanceof InvitationError) return c.json({ error: err.message }, err.status);
      throw err;
    }
  })

  .delete("/invitations/:id", async (c) => {
    await db.delete(invitation).where(and(eq(invitation.id, c.req.param("id")), isNull(invitation.acceptedAt)));
    return c.body(null, 204);
  })

  /**
   * Two distinct "roles": `role` = access (admin/member), `title` = role shown
   * on the profile (free text: spouse, developer…).
   */
  .patch("/users/:id", async (c) => {
    const body = z
      .object({ role: z.enum(["admin", "user"]).optional(), title: z.string().trim().min(1).max(60).optional(), uiMode: z.enum(UI_MODES).optional() })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: tr(messages).emptyTitle }, 400);
    const id = c.req.param("id");
    // No removing your own rights: the instance must never end up without an admin.
    if (body.data.role && id === c.get("user").id && body.data.role !== "admin") {
      return c.json({ error: tr(messages).ownAdminRights }, 400);
    }
    const [target] = await db.select({ role: user.role }).from(user).where(eq(user.id, id));
    if (!target) return c.json({ error: "not_found" }, 404);
    // An admin's interface is theirs to choose (PUT /me/ui-mode); one just made admin starts on the full one.
    if (body.data.uiMode && (target.role === "admin" || body.data.role === "admin")) return c.json({ error: tr(messages).ownInterface }, 400);
    const patch = body.data.role === "admin" && target.role !== "admin" ? { ...body.data, uiMode: "full" as const } : body.data;
    const [row] = await db.update(user).set(patch).where(eq(user.id, id)).returning({ id: user.id });
    if (!row) return c.json({ error: "not_found" }, 404);
    // Their open apps switch interface (and role) without signing in again.
    if (body.data.uiMode || body.data.role) publishToUser(id, { type: "session.changed" });
    return c.body(null, 204);
  })

  /**
   * The account and everything personal to it go (sessions, 2FA, access, availability, notifications:
   * cascades in the schema). Their messages, tasks and conversations stay, without an author.
   */
  .delete("/users/:id", async (c) => {
    const id = c.req.param("id");
    // Not yourself: the instance must never end up without an admin.
    if (id === c.get("user").id) return c.json({ error: tr(messages).ownAccount }, 400);
    const memberships = await db.select({ id: conversationMember.conversationId }).from(conversationMember).where(eq(conversationMember.userId, id));
    const [row] = await db.delete(user).where(eq(user.id, id)).returning({ id: user.id });
    if (!row) return c.json({ error: "not_found" }, 404);
    for (const m of memberships) forgetMembers(m.id);
    void syncSessionSearch();
    return c.body(null, 204);
  })

  .put("/users/:id/agents", async (c) => {
    const body = z.object({ agentIds: z.array(z.string()) }).safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    const userId = c.req.param("id");
    await db.transaction(async (tx) => {
      await tx.delete(agentAccess).where(eq(agentAccess.userId, userId));
      if (body.data.agentIds.length) {
        await tx.insert(agentAccess).values(body.data.agentIds.map((agentId) => ({ userId, agentId })));
      }
    });
    void syncSessionSearch();
    return c.body(null, 204);
  })

  /**
   * Models the agents can use (every provider signed in on their Hermes profiles, deduplicated),
   * Claude Code's and Codex's for their subscription owner, and the ones blocked for each employee.
   */
  .get("/models", async (c) => {
    const ownerId = async (email: string) =>
      email.trim() ? (await db.select({ id: user.id }).from(user).where(sql`lower(${user.email}) = ${email.trim().toLowerCase()}`))[0] : undefined;
    const [agents, blocks, ownerRow, codexOwner, withDefault] = await Promise.all([
      db.select({ hermesProfile: agent.hermesProfile }).from(agent).where(eq(agent.onboarding, false)),
      db.select().from(modelBlock),
      ownerId(env.CLAUDE_CODE_OWNER_EMAIL),
      ownerId(env.CODEX_OWNER_EMAIL || env.CLAUDE_CODE_OWNER_EMAIL),
      db.select({ id: user.id, model: user.defaultModel }).from(user).where(isNotNull(user.defaultModel)),
    ]);
    const [results, ccModels, cxModels] = await Promise.all([
      Promise.allSettled(agents.map((a) => modelOptions(a.hermesProfile))),
      ownerRow ? claudeCodeModels().catch((err) => (console.error("claude code: models", err), [])) : [],
      codexOwner ? codexModels().catch((err) => (console.error("codex: models", err), [])) : [],
    ]);
    const providers = new Map<string, Map<string, { id: string; reasoning: boolean; label?: string }>>();
    for (const r of results) {
      if (r.status !== "fulfilled") continue;
      for (const p of [{ provider: r.value.provider, models: r.value.models }, ...r.value.others]) {
        const models = providers.get(p.provider) ?? new Map();
        for (const m of p.models) models.set(m.id, m);
        providers.set(p.provider, models);
      }
    }
    const blocked: Record<string, string[]> = {};
    for (const b of blocks) (blocked[b.userId] ??= []).push(b.model);
    const defaults: Record<string, string> = {};
    for (const u of withDefault) defaults[u.id] = u.model!;
    return c.json({
      providers: [
        ...[...providers].map(([provider, models]) => ({ provider, models: [...models.values()], onlyFor: null as string | null })),
        // Personal subscription: only its owner can be allowed or forbidden these models.
        ...(ownerRow && ccModels.length
          ? [{ provider: CLAUDE_CODE_PROVIDER, models: ccModels.map(({ id, reasoning, label }) => ({ id, reasoning, label })), onlyFor: ownerRow.id }]
          : []),
        ...(codexOwner && cxModels.length
          ? [{ provider: CODEX_PROVIDER, models: cxModels.map(({ id, reasoning, label }) => ({ id, reasoning, label })), onlyFor: codexOwner.id }]
          : []),
      ],
      blocked,
      /** Each employee's default model (`provider::model`), when an admin set one. */
      defaults,
      unreachable: results.filter((r) => r.status === "rejected").length,
    });
  })

  .put("/users/:id/models", async (c) => {
    const body = z.object({ blocked: z.array(z.string().max(200)).max(500) }).safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    const userId = c.req.param("id");
    const models = [...new Set(body.data.blocked)];
    await db.transaction(async (tx) => {
      await tx.delete(modelBlock).where(eq(modelBlock.userId, userId));
      if (models.length) await tx.insert(modelBlock).values(models.map((model) => ({ userId, model })));
      // Their default model just got blocked: back to each bot's own (the next allowed one, models.ts).
      await tx.update(user).set({ defaultModel: null }).where(and(eq(user.id, userId), inArray(user.defaultModel, models.length ? models : [""])));
    });
    return c.body(null, 204);
  })

  /** The model an employee's conversations start on (`provider::model`, one they are allowed); null = each bot's own default. */
  .put("/users/:id/default-model", async (c) => {
    const body = z.object({ model: z.string().regex(/^[^:]+::.+$/).max(200).nullable() }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    const userId = c.req.param("id");
    if (body.data.model && (await blockedModels(userId)).has(body.data.model)) return c.json({ error: "forbidden_model" }, 400);
    const [row] = await db.update(user).set({ defaultModel: body.data.model }).where(eq(user.id, userId)).returning({ id: user.id });
    return row ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
  })

  /** A colleague's iMessage link (Users › member): linked or not, and to which number. */
  .get("/users/:id/imessage", async (c) => c.json(await imessageState(c.req.param("id"))))

  /**
   * A code for a colleague to link their iPhone, valid a week, with the page to pass on
   * (imessageShareLink). Their previous code, and one they asked for themselves, stop working.
   */
  .post("/users/:id/imessage/code", async (c) => {
    const userId = c.req.param("id");
    if (!(await imessageState(userId)).available) return c.json({ error: "not_found" }, 404);
    const [row] = await db.select({ id: user.id }).from(user).where(eq(user.id, userId));
    if (!row) return c.json({ error: "not_found" }, 404);
    const code = await newImessageCode(userId, SHARED_CODE_TTL_MS);
    return c.json({ ...code, link: imessageShareLink(code.code) });
  })

  /** Emails that page to the colleague, for the code the admin is looking at (still theirs, not expired). */
  .post("/users/:id/imessage/mail", async (c) => {
    const body = z.object({ code: z.string().min(1).max(20) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    const userId = c.req.param("id");
    const [row] = await db.select({ email: user.email, locale: user.locale }).from(user).where(eq(user.id, userId));
    if (!row) return c.json({ error: "not_found" }, 404);
    if (!(await isPendingCode(userId, body.data.code))) return c.json({ error: "code_expired" }, 410);
    if (!(await mailEnabled())) return c.json({ sent: false });
    const [org, state] = await Promise.all([getOrg(), imessageState(userId)]);
    if (!state.available) return c.json({ error: "not_found" }, 404);
    const [link] = await db.select({ expiresAt: schema.imessageLink.codeExpiresAt }).from(schema.imessageLink).where(eq(schema.imessageLink.userId, userId));
    const mail = imessageLinkMail({
      link: imessageShareLink(body.data.code),
      code: body.data.code,
      address: state.address,
      sentBy: c.get("user").name,
      expiresAt: link?.expiresAt ?? new Date(Date.now() + SHARED_CODE_TTL_MS),
      orgName: org.name,
      locale: await userLocale(row.locale),
      timezone: org.timezone,
    });
    await sendMail(row.email, mail.subject, mail.html, mail.text);
    return c.json({ sent: true });
  })

  /** Organization: name, agent language, time zone (set at install time). */
  .get("/org", async (c) => c.json(await getOrg()))

  /** Organization logo: raw body, already cropped by the app. */
  .put("/org/avatar", async (c) => {
    const upload = await readAvatar(c.req);
    if ("error" in upload) return c.json({ error: upload.error }, upload.status);
    const at = new Date();
    await db
      .insert(schema.orgAvatar)
      .values({ id: ORG_AVATAR_ID, ...upload, updatedAt: at })
      .onConflictDoUpdate({ target: schema.orgAvatar.id, set: { ...upload, updatedAt: at } });
    invalidateOrg();
    return c.json({ image: orgAvatarUrl(at) });
  })

  .delete("/org/avatar", async (c) => {
    await db.delete(schema.orgAvatar).where(eq(schema.orgAvatar.id, ORG_AVATAR_ID));
    invalidateOrg();
    return c.body(null, 204);
  })

  .put("/org", async (c) => {
    const body = z
      .object({
        name: z.string().trim().min(1).max(80).optional(),
        locale: z.enum(["fr", "en"]).optional(),
        timezone: z
          .string()
          .refine((tz) => {
            try {
              new Intl.DateTimeFormat("fr", { timeZone: tz });
              return true;
            } catch {
              return false;
            }
          })
          .optional(),
        requireTwoFactor: z.boolean().optional(),
        newBotsAllTools: z.boolean().optional(),
      })
      .safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    // The admin who requires it has it first: otherwise the next request would lock them out.
    if (body.data.requireTwoFactor && !c.get("user").twoFactorEnabled) return c.json({ error: tr(errors).twoFactorFirst }, 409);
    await saveOrg(body.data, c.get("user").id);
    return c.json(await getOrg());
  })

  /** Agora's GitHub App: where it is installed; null when it wasn't created. */
  .get("/github-app", async (c) => c.json(await githubAppState()))
  .delete("/github-app", async (c) => {
    await removeGithubApp();
    forgetRepos();
    return c.json(null);
  })

  /** The app's own integrations (Resend, logo.dev). */
  .get("/integrations", async (c) => c.json(await listIntegrations()))

  .put("/integrations/:id", async (c) => {
    const body = z.record(z.string(), z.string().max(2000)).safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    try {
      await saveIntegration(c.req.param("id"), body.data, c.get("user").id);
    } catch (err) {
      if (err instanceof IntegrationError) return c.json({ error: err.message }, 400);
      throw err;
    }
    return c.json(await listIntegrations());
  })

  .delete("/integrations/:id", async (c) => {
    try {
      await removeIntegration(c.req.param("id"));
      // Without logo.dev, the logos it provided aren't kept.
      if (c.req.param("id") === "logodev") await clearBrandLogos();
    } catch (err) {
      if (err instanceof IntegrationError) return c.json({ error: err.message }, 404);
      throw err;
    }
    return c.json(await listIntegrations());
  })

  /** Shared memory: injected into every agent's context, on every message. */
  .get("/memory", async (c) => c.json({ value: await companyMemory(), max: COMPANY_MEMORY_MAX }))

  .put("/memory", async (c) => {
    const body = z.object({ value: z.string().max(COMPANY_MEMORY_MAX) }).safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    await db
      .insert(setting)
      .values({ key: COMPANY_MEMORY_KEY, value: body.data.value, updatedBy: c.get("user").id })
      .onConflictDoUpdate({ target: setting.key, set: { value: body.data.value, updatedBy: c.get("user").id } });
    return c.body(null, 204);
  })

  .get("/agents", async (c) => c.json(await db.select().from(agent).orderBy(agent.createdAt)))

  /** Creates the agent and its Hermes profile. */
  .post("/agents", async (c) => {
    const body = agentInput.safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    if (body.data.hermesProfile === "default") return c.json({ error: tr(messages).reservedProfile }, 400);
    const [taken] = await db.select({ id: agent.id }).from(agent).where(eq(agent.hermesProfile, body.data.hermesProfile));
    if (taken) return c.json({ error: tr(messages).profileInUse }, 409);
    try {
      await createProfile(body.data.hermesProfile, `Agent « ${body.data.name} »`);
    } catch (err) {
      const message = err instanceof HermesError ? err.message : tr(errors).profileCreateFailed;
      return c.json({ error: message }, 502);
    }
    // Whoever creates the agent can talk to it: every list of agents only shows those one has access to.
    const row = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(agent)
        .values({ id: crypto.randomUUID(), ...body.data })
        .returning();
      await tx.insert(agentAccess).values({ userId: c.get("user").id, agentId: created!.id });
      return created;
    });
    await assignMailbox(row!.id, row!.name);
    return c.json(row, 201);
  })

  /** `master: true` makes it the default agent, in place of the previous one (one at most). */
  .patch("/agents/:id", async (c) => {
    const body = agentInput
      .partial()
      .extend({ master: z.literal(true).optional(), mailbox: z.string().trim().toLowerCase().regex(MAILBOX).optional() })
      .safeParse(await c.req.json());
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    const id = c.req.param("id");
    if (body.data.mailbox) {
      const [taken] = await db.select({ id: agent.id }).from(agent).where(and(eq(agent.mailbox, body.data.mailbox), sql`${agent.id} <> ${id}`));
      if (taken) return c.json({ error: tr(messages).mailboxInUse }, 409);
    }
    const row = await db.transaction(async (tx) => {
      const [exists] = await tx.select({ id: agent.id }).from(agent).where(eq(agent.id, id));
      if (!exists) return null;
      if (body.data.master) await tx.update(agent).set({ master: false }).where(and(eq(agent.master, true), sql`${agent.id} <> ${id}`));
      const [updated] = await tx.update(agent).set(body.data).where(eq(agent.id, id)).returning();
      return updated;
    });
    return row ? c.json(row) : c.json({ error: "not_found" }, 404);
  });
