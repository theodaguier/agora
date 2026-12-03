/** What became of a webhook's last call: a turn started, or why not. */
export type BotWebhookStatus = "accepted" | "duplicate" | "rate_limited" | "no_access";

/** An agent's trigger (Settings › Agents › Triggers), as GET /agents/:id/webhooks lists it. */
export type BotWebhook = {
  id: string;
  name: string;
  instructions: string;
  dedupeField: string | null;
  autoMerge: boolean;
  enabled: boolean;
  /** Cron expression: Agora starts it at these times itself; null = only its address does. */
  schedule: string | null;
  timezone: string | null;
  nextRunAt: string | null;
  lastReceivedAt: string | null;
  lastStatus: BotWebhookStatus | null;
  owner: string;
};

/**
 * System events posted in a conversation ("Théo added Legal"). They are stored
 * with their parameters so every member reads them in their own language; the
 * message text holds a rendering in the organization's language, used for the
 * agents' context and as a fallback.
 */
export type ConversationEvent =
  | { type: "group.created"; actor: string }
  /** A discussion opened inside a project. */
  | { type: "discussion.created"; actor: string }
  /** A bot named a discussion opened without a name (`actor`: the bot). */
  | { type: "discussion.titled"; actor: string; title: string }
  /** The project's context was rewritten, by a member or a bot; `summary`: what changed, in a few words. */
  | { type: "project.context"; actor: string; summary?: string }
  | { type: "project.status"; actor: string; status: "planned" | "in_progress" | "paused" | "done" | "cancelled" }
  | { type: "group.renamed"; actor: string; title: string }
  | { type: "group.unnamed"; actor: string }
  | { type: "members.added"; actor: string; names: string[] }
  | { type: "member.removed"; actor: string; name: string }
  | { type: "member.left"; actor: string }
  | { type: "bot.failed"; bot: string }
  | { type: "bot.noAllowedModel"; bot: string }
  /** The API restarted while the bot was replying: the reply is lost. */
  | { type: "bot.interrupted"; bot: string }
  | { type: "relay.limit" }
  /** "@all": no bot of the group was found concerned by the message. */
  | { type: "all.none" }
  /** Posted in a direct conversation: the bot brought other bots into a group opened from it. */
  | { type: "relay.group"; bot: string; bots: string[]; conversationId: string }
  | { type: "session.reset"; actor: string }
  /** A Claude Code session started in the conversation, by a bot (or by its owner: bot null). */
  | { type: "code.started"; bot: string | null; title: string; sessionId: string }
  /** A pull request of a Claude Code session opened or merged (by its owner from the panel, or by Agora). */
  | { type: "code.pr"; actor: string; title: string; sessionId: string; number: number; url: string; merged: boolean }
  /** A session the bot started needs it (its run ended or failed, or it asks a question): the bot takes over by itself. */
  | { type: "code.wake"; bot: string; title: string; sessionId: string; reason: "idle" | "failed" | "question" }
  /** An outside service called a webhook of the bot: it starts by itself. */
  | { type: "webhook.received"; bot: string; name: string }
  /** The colleague the bot wrote to for this person (```message-person``` block) answered: the bot takes over here. */
  | { type: "person.answered"; actor: string; conversationId: string }
  | { type: "session.compacted"; actor: string }
  | { type: "session.compactFailed"; bot: string }
  | { type: "agent.updated" }
  | { type: "agent.ready"; name: string }
  | { type: "skill.refused"; skill: string }
  | { type: "skill.installed"; skill: string; bot: string }
  | { type: "skill.shared"; skill: string }
  | { type: "skill.failed"; skill: string; error: string }
  /** Bots created at a bot's request (```bot-create``` block); `confined`: without the risky tools, like every new profile by default. */
  | { type: "bots.created"; names: string[]; confined?: boolean }
  | { type: "bots.refused"; names: string[] }
  | { type: "bots.failed"; error: string }
  | { type: "mcp.exists"; name: string }
  | { type: "mcp.approved"; title: string }
  | { type: "mcp.refused"; title: string }
  | { type: "mcp.installed"; title: string; tools: number; bot: string | null; restartNeeded: boolean }
  /** A bot asked for a connector the instance already has: turned on for it (admin requester). */
  | { type: "mcp.enabled"; title: string; bot: string; restartNeeded: boolean }
  /** Same, but an admin has to turn it on for the bot. */
  | { type: "mcp.notEnabled"; title: string; bot: string }
  /** A request for this connector is already waiting for an admin or for its authorization. */
  | { type: "mcp.pending"; title: string }
  | { type: "task.assigned"; actor: string; title: string; assignee: string }
  | { type: "task.status"; actor: string; title: string; status: "todo" | "in_progress" | "done" }
  | { type: "task.priority"; actor: string; title: string; priority: "low" | "normal" | "high" | "urgent" }
  /** `until` null: turned off; shown in the person's time zone. */
  | { type: "availability.dnd"; actor: string; person: string; until: string | null; timezone: string }
  | { type: "availability.hours"; actor: string; person: string }
  | { type: "availability.absence"; actor: string; person: string; kind: "vacation" | "sick" | "other"; startOn: string; endOn: string; removed: boolean }
  /** A bot asks to use a login of the Coffre-fort: the app shows the request (`requestId`, GET /api/vaults/requests/:id) as a card. */
  | { type: "vault.request"; bot: string; item: string; requestId: string; ask?: boolean }
  /** A bot used a login it may use without asking (a standing permission): said where it happened. */
  | { type: "vault.used"; bot: string; item: string }
  /** A bot asks to merge a GitHub pull request: the app shows the request (`requestId`, GET /api/github/merge-requests/:id) as a card. */
  | { type: "github.merge"; bot: string; repo: string; number: number; title: string; requestId: string };

export type EventLocale = "en" | "fr";

const PROJECT_STATUS_EN = { planned: "Planned", in_progress: "In progress", paused: "Paused", done: "Done", cancelled: "Cancelled" } as const;
const PROJECT_STATUS_FR = { planned: "Prévu", in_progress: "En cours", paused: "En pause", done: "Terminé", cancelled: "Annulé" } as const;

const list = (names: string[], and: string) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} ${and} ${names.at(-1)}`;

export function renderEvent(e: ConversationEvent, locale: EventLocale): string {
  const fr = locale === "fr";
  switch (e.type) {
    case "group.created":
      // Every group is a project now (a discussion has its own event).
      return fr ? `${e.actor} a créé le projet` : `${e.actor} created the project`;
    case "discussion.created":
      return fr ? `${e.actor} a ouvert la discussion` : `${e.actor} started the discussion`;
    case "person.answered":
      return fr ? `${e.actor} a répondu` : `${e.actor} answered`;
    case "discussion.titled":
      return fr ? `${e.actor} a nommé la discussion « ${e.title} »` : `${e.actor} named the discussion “${e.title}”`;
    case "project.context":
      return fr
        ? `${e.actor} a mis à jour le contexte du projet${e.summary ? ` : ${e.summary}` : ""}`
        : `${e.actor} updated the project context${e.summary ? `: ${e.summary}` : ""}`;
    case "project.status": {
      const label = (fr ? PROJECT_STATUS_FR : PROJECT_STATUS_EN)[e.status];
      return fr ? `${e.actor} a passé le projet en « ${label} »` : `${e.actor} set the project to “${label}”`;
    }
    case "group.renamed":
      return fr ? `${e.actor} a renommé le groupe « ${e.title} »` : `${e.actor} renamed the group “${e.title}”`;
    case "group.unnamed":
      return fr ? `${e.actor} a retiré le nom du groupe` : `${e.actor} removed the group name`;
    case "members.added":
      return fr ? `${e.actor} a ajouté ${list(e.names, "et")}` : `${e.actor} added ${list(e.names, "and")}`;
    case "member.removed":
      return fr ? `${e.actor} a retiré ${e.name}` : `${e.actor} removed ${e.name}`;
    case "member.left":
      return fr ? `${e.actor} a quitté le groupe` : `${e.actor} left the group`;
    case "bot.failed":
      return fr ? `${e.bot} n'a pas pu répondre.` : `${e.bot} couldn't reply.`;
    case "bot.interrupted":
      return fr
        ? `La réponse de ${e.bot} a été interrompue par un redémarrage du serveur. Renvoie ton message pour la relancer.`
        : `${e.bot}'s reply was interrupted by a server restart. Send your message again to retry.`;
    case "bot.noAllowedModel":
      return fr
        ? `${e.bot} n'a pas pu répondre : aucun de ses modèles n'est autorisé. Voir avec un administrateur.`
        : `${e.bot} couldn't reply: none of its models are allowed. Check with an administrator.`;
    case "agent.updated":
      return fr ? "Personnalité de l'agent mise à jour" : "Agent personality updated";
    case "agent.ready":
      return fr ? `${e.name} est prêt` : `${e.name} is ready`;
    case "relay.limit":
      return fr ? "Limite de relais entre bots atteinte." : "Bot-to-bot relay limit reached.";
    case "all.none":
      return fr ? "Aucun bot du groupe n'est concerné par ce message." : "No bot in the group is concerned by this message.";
    case "relay.group":
      return fr ? `${e.bot} a ouvert un groupe avec ${list(e.bots, "et")}` : `${e.bot} opened a group with ${list(e.bots, "and")}`;
    case "code.started":
      return e.bot
        ? fr
          ? `${e.bot} a lancé une session de code : ${e.title}`
          : `${e.bot} started a code session: ${e.title}`
        : fr
          ? `Session de code lancée : ${e.title}`
          : `Code session started: ${e.title}`;
    case "code.pr":
      return e.merged
        ? fr
          ? `${e.actor} a mergé la PR #${e.number} de la session « ${e.title} »`
          : `${e.actor} merged PR #${e.number} of the “${e.title}” session`
        : fr
          ? `${e.actor} a ouvert la PR #${e.number} de la session « ${e.title} »`
          : `${e.actor} opened PR #${e.number} of the “${e.title}” session`;
    case "code.wake":
      return {
        idle: fr ? `« ${e.title} » est terminée, ${e.bot} reprend la main` : `“${e.title}” is done, ${e.bot} takes over`,
        failed: fr ? `« ${e.title} » a échoué, ${e.bot} reprend la main` : `“${e.title}” failed, ${e.bot} takes over`,
        question: fr ? `La session « ${e.title} » pose une question à ${e.bot}` : `The “${e.title}” session asks ${e.bot} a question`,
      }[e.reason];
    case "webhook.received":
      return fr ? `Déclencheur « ${e.name} » reçu, ${e.bot} prend la main` : `“${e.name}” trigger received, ${e.bot} takes over`;
    case "session.reset":
      return fr ? `${e.actor} a démarré un nouveau contexte` : `${e.actor} started a fresh context`;
    case "session.compacted":
      return fr ? `${e.actor} a compacté le contexte` : `${e.actor} compacted the context`;
    case "session.compactFailed":
      return fr ? `Le contexte de ${e.bot} n'a pas pu être compacté.` : `${e.bot}'s context couldn't be compacted.`;
    case "skill.refused":
      return fr ? `Skill ${e.skill} refusé par un administrateur.` : `Skill ${e.skill} declined by an administrator.`;
    case "skill.shared":
      return fr ? `Skill ${e.skill} ajouté pour tous les bots.` : `Skill ${e.skill} added for every bot.`;
    case "skill.installed":
      return fr ? `Skill ${e.skill} installé pour ${e.bot}.` : `Skill ${e.skill} installed for ${e.bot}.`;
    case "skill.failed":
      return fr ? `Skill ${e.skill} non installé : ${e.error}` : `Skill ${e.skill} not installed: ${e.error}`;
    case "bots.created": {
      const ready = fr ? `${list(e.names, "et")} ${e.names.length > 1 ? "sont prêts" : "est prêt"}.` : `${list(e.names, "and")} ${e.names.length > 1 ? "are" : "is"} ready.`;
      if (e.confined === false) return ready;
      return fr
        ? `${ready} Navigateur et terminal restent coupés tant qu'un administrateur ne les active pas dans Administration › Agents.`
        : `${ready} Browser and terminal stay off until an administrator turns them on in Administration › Agents.`;
    }
    case "bots.refused":
      return fr ? `Création de ${list(e.names, "et")} refusée par un administrateur.` : `Creating ${list(e.names, "and")} was declined by an administrator.`;
    case "bots.failed":
      return fr ? `Bots non créés : ${e.error}` : `Bots not created: ${e.error}`;
    case "mcp.exists":
      return fr ? `Un connecteur « ${e.name} » existe déjà : demande ignorée.` : `A “${e.name}” connector already exists: request ignored.`;
    case "mcp.enabled": {
      const restart = e.restartNeeded ? (fr ? " Un administrateur doit redémarrer Hermes pour l'activer." : " An administrator must restart Hermes to enable it.") : "";
      return fr ? `Connecteur ${e.title} activé pour ${e.bot}.${restart}` : `Connector ${e.title} enabled for ${e.bot}.${restart}`;
    }
    case "mcp.notEnabled":
      return fr
        ? `Le connecteur ${e.title} existe déjà. Un administrateur peut l'activer pour ${e.bot} dans Administration › Agents.`
        : `The ${e.title} connector already exists. An administrator can enable it for ${e.bot} in Administration › Agents.`;
    case "mcp.pending":
      return fr ? `Une demande de connecteur ${e.title} est déjà en cours.` : `A request for the ${e.title} connector is already in progress.`;
    case "mcp.approved":
      return fr ? `Connecteur ${e.title} validé par un administrateur.` : `Connector ${e.title} approved by an administrator.`;
    case "mcp.refused":
      return fr ? `Connecteur ${e.title} refusé par un administrateur.` : `Connector ${e.title} declined by an administrator.`;
    case "task.assigned":
      return fr ? `${e.actor} a assigné « ${e.title} » à ${e.assignee}` : `${e.actor} assigned “${e.title}” to ${e.assignee}`;
    case "task.status":
      if (e.status === "done") return fr ? `${e.actor} a terminé « ${e.title} »` : `${e.actor} completed “${e.title}”`;
      if (e.status === "in_progress") return fr ? `${e.actor} a commencé « ${e.title} »` : `${e.actor} started “${e.title}”`;
      return fr ? `${e.actor} a remis « ${e.title} » à faire` : `${e.actor} moved “${e.title}” back to to-do`;
    case "availability.dnd": {
      if (!e.until) return fr ? `${e.actor} a désactivé « ne pas déranger » pour ${e.person}` : `${e.actor} turned off do not disturb for ${e.person}`;
      const at = new Date(e.until).toLocaleString(fr ? "fr-FR" : "en-US", { timeZone: e.timezone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
      return fr ? `${e.actor} a mis ${e.person} en « ne pas déranger » jusqu'au ${at}` : `${e.actor} set ${e.person} to do not disturb until ${at}`;
    }
    case "availability.hours":
      return fr ? `${e.actor} a modifié les horaires de travail de ${e.person}` : `${e.actor} changed ${e.person}'s working hours`;
    case "vault.request":
      if (e.ask) return fr ? `${e.bot} demande un identifiant pour ${e.item}` : `${e.bot} asks for a login to ${e.item}`;
      return fr ? `${e.bot} demande à utiliser l'identifiant ${e.item}` : `${e.bot} asks to use the login ${e.item}`;
    case "vault.used":
      return fr ? `${e.bot} a utilisé l'identifiant ${e.item}, autorisé sans redemander` : `${e.bot} used the login ${e.item}, allowed without asking`;
    case "github.merge":
      return fr ? `${e.bot} demande à merger la PR #${e.number}` : `${e.bot} asks to merge PR #${e.number}`;
    case "availability.absence": {
      const d = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString(fr ? "fr-FR" : "en-US", { day: "numeric", month: "short", timeZone: "UTC" });
      const days = e.startOn === e.endOn ? (fr ? `le ${d(e.startOn)}` : `on ${d(e.startOn)}`) : fr ? `du ${d(e.startOn)} au ${d(e.endOn)}` : `from ${d(e.startOn)} to ${d(e.endOn)}`;
      // A sick day reads as a plain absence, like everywhere else.
      const what = e.kind === "vacation" ? (fr ? "un congé" : "leave") : fr ? "une absence" : "an absence";
      if (e.removed) return fr ? `${e.actor} a retiré ${what} de ${e.person} ${days}` : `${e.actor} removed ${e.person}'s ${what.replace(/^an? /, "")} ${days}`;
      return fr ? `${e.actor} a noté ${what} pour ${e.person} ${days}` : `${e.actor} added ${what} for ${e.person} ${days}`;
    }
    case "task.priority": {
      const label = fr
        ? { low: "basse", normal: "normale", high: "haute", urgent: "urgente" }[e.priority]
        : { low: "low", normal: "normal", high: "high", urgent: "urgent" }[e.priority];
      return fr ? `${e.actor} a passé « ${e.title} » en priorité ${label}` : `${e.actor} set “${e.title}” to ${label} priority`;
    }
    case "mcp.installed": {
      const tools = e.tools ? (fr ? ` (${e.tools} outil${e.tools > 1 ? "s" : ""})` : ` (${e.tools} tool${e.tools > 1 ? "s" : ""})`) : "";
      const bot = e.bot ? (fr ? ` pour ${e.bot}` : ` for ${e.bot}`) : "";
      const restart = e.restartNeeded ? (fr ? " Un administrateur doit redémarrer Hermes pour l'activer." : " An administrator must restart Hermes to enable it.") : "";
      return fr ? `Connecteur ${e.title} installé${tools}${bot}.${restart}` : `Connector ${e.title} installed${tools}${bot}.${restart}`;
    }
  }
}
