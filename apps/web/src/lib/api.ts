import type { CodeSessionRef, ConversationEvent, IntegrationType, ProjectInfo, ProjectStatus, PreviewRef, ViewAction, ViewBlock } from "@agora/core";
import { defineMessages, getLocale, tr } from "@/i18n";

const messages = defineMessages({
  en: { avatarUploadFailed: "Couldn't upload the photo." },
  fr: { avatarUploadFailed: "Envoi de la photo impossible." },
});
import type { AvatarShape } from "./agent-avatar";

export type AgentAvatarSpec = { shape: AvatarShape; color: string };

export type AgentSummary = {
  id: string;
  name: string;
  avatar: AgentAvatarSpec;
  onboarding: boolean;
  /** The default agent: it answers when nobody picked one. */
  master?: boolean;
  /** What it is for, from its SOUL.md (GET /agents only). */
  role?: string | null;
  /** Messages it wrote in your conversations (GET /agents only). */
  messageCount?: number;
  /** When it last wrote in your conversations (GET /agents only). */
  lastMessageAt?: string | null;
};

/** A bot's profile, as everyone sees it; `access`: you may write to it. */
export type AgentProfile = AgentSummary & { createdAt: string; access: boolean };

export type Person = { id: string; name: string; image: string | null; username?: string | null; title?: string };

/** Colleague's profile, as everyone sees it. */
export type UserProfile = {
  id: string;
  name: string;
  image: string | null;
  username: string | null;
  title: string;
  bio: string;
  email: string;
  /** When they joined. */
  createdAt: string;
  /** What they're working on right now. */
  currentTask: { id: string; title: string; status: TaskStatus } | null;
};

export type TaskStatus = "todo" | "in_progress" | "done";
export type TaskPriority = "low" | "normal" | "high" | "urgent";

export type Task = {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  /** Day it is due (YYYY-MM-DD), or null. */
  dueOn: string | null;
  /** People working on it. */
  /** People working on it; `current`: it's what they're working on right now. */
  assignees: { id: string; name: string; image: string | null; current: boolean }[];
  /** The bot that assigned it, otherwise the colleague. */
  assignedBy:
    | { kind: "agent"; id: string; name: string; avatar: AgentAvatarSpec }
    | { kind: "user"; id: string; name: string; image: string | null }
    | null;
  /** For a bot's task: the colleague whose conversation it came from. */
  requestedBy: { id: string; name: string } | null;
  conversationId: string | null;
  completedAt: string | null;
  createdAt: string;
  canEdit: boolean;
  canDelete: boolean;
};

/** Figures of one part of the morning recap: the whole team, or the signed-in account. */
export type DigestStats = {
  tasks: { done: number; created: number; open: number; overdue: number };
  messages: number;
  conversations: number;
  agents: number;
  /** Null when usage is shown to admins only. */
  usage: {
    tokens: number;
    cost: number;
    byAgent: { id: string; name: string; avatar: AgentAvatarSpec; tokens: number; cost: number }[];
    byModel: { provider: string; model: string; tokens: number; cost: number }[];
  } | null;
  /** Local hours ("00"–"23") when the period is one day, days (YYYY-MM-DD) otherwise. */
  series: { t: string; messages: number; tokens: number; tasksDone: number }[];
  /** Most active members (team part). */
  people?: { id: string; name: string; image: string | null; tasksDone: number; messages: number }[];
};

/** One rate-limit window of a coding subscription (Claude Code, Codex): 5 hours, or the week; `model`: a window for one model family only (Opus, Sonnet). */
export type PlanWindow = { usedPercent: number; resetsAt: string | null; windowMins: number; model: string | null };
/** `account`: email of the subscription in use; `at`: when the figures were read. */
export type PlanLimits = { id: "claude-code" | "codex"; plan: string | null; account: string | null; windows: PlanWindow[]; at: string };

/** Morning recap (08:30): the previous day, or the previous week on Mondays. Texts mention people as @handle and bots as @Name. */
export type Digest = {
  id: string;
  /** Day it was written (YYYY-MM-DD). */
  day: string;
  kind: "daily" | "weekly";
  /** Days covered, inclusive (YYYY-MM-DD). */
  periodStart: string;
  periodEnd: string;
  team: { headline: string; done: string[]; inProgress: string[]; next: string[] };
  /** Addressed to the signed-in account; null when they had nothing going on. */
  personal: { headline: string; done: string[]; next: string[]; attention: string[]; stats: DigestStats | null } | null;
  stats: DigestStats | null;
  /** Every bot, so their mentions show with their avatar. */
  agents: AgentSummary[];
  createdAt: string;
  seen: boolean;
};

/** Morning recap settings (admin). Days: 0 = Sunday … 6 = Saturday. */
export type DigestConfig = { enabled: boolean; time: string; days: number[]; weeklyDay: number | null; personal: boolean; usageForMembers: boolean };

export type DigestAdmin = {
  config: DigestConfig;
  timezone: string;
  last: { day: string; kind: Digest["kind"]; periodStart: string; periodEnd: string; status: "ready" | "empty" | "failed"; error: string | null; updatedAt: string } | null;
  next: { day: string; time: string; kind: Digest["kind"] } | null;
  running: boolean;
};

/** Profile editable by its owner (and prefilled by an invitation). */
export type ProfileInput = { firstName: string; lastName: string; title: string; username?: string; bio?: string };

export type ConversationKind = "direct" | "group";

/** Sidebar row. */
export type InboxKind = "mention" | "reply" | "task.assigned" | "task.done";

/** A mention, a reply or a task that concerns you. */
export type InboxItem = {
  id: string;
  kind: InboxKind;
  /** Excerpt of the message, or the task's title when it was sent. */
  text: string;
  read: boolean;
  createdAt: string;
  conversationId: string | null;
  messageId: string | null;
  task: { id: string; title: string; status: TaskStatus } | null;
  actor: { kind: "agent"; id: string; name: string; avatar: AgentAvatarSpec } | { kind: "user"; id: string; name: string; image: string | null } | null;
};

export type Inbox = { items: InboxItem[]; unread: number };

/** A mail held for an agent until someone who can use it decides (the Accueil); its card is in `conversationId`. */
export type PendingMail = { id: string; agentId: string; agentName: string; sender: string; senderName: string | null; subject: string; createdAt: string; conversationId: string | null };

export type ConversationSummary = {
  id: string;
  kind: ConversationKind;
  title: string | null;
  /** A group's (a project's) one-line description. */
  description: string | null;
  /** A project's emoji; null = a folder. */
  emoji: string | null;
  /** A group's logo; null = its participants' faces. */
  image: string | null;
  /** The project a discussion belongs to; null for a project, a direct conversation. */
  parentId: string | null;
  /** A discussion kept in its project's sidebar whatever its activity. */
  pinned: boolean;
  /** A discussion put away in its project's archive. */
  archived: boolean;
  /** A project's status; null on anything else. */
  status: ProjectStatus | null;
  members: Person[];
  agents: AgentSummary[];
  preview: { text: string; event: ConversationEvent | null; author: string | null; fromMe: boolean } | null;
  lastAt: string;
  unread: boolean;
};

/** Bot reply being written. */
/** Approval requested by the agent during its turn (sensitive command, question from an MCP server). */
export type PendingApproval = { id: string; command: string; description: string; choices: ("once" | "session" | "always" | "deny")[] };

export type ActiveTurn = {
  turnId: string;
  startedAt?: string;
  agentId: string;
  requestedBy: string | null;
  text: string;
  tools: { name: string; status: string }[];
  approval?: PendingApproval | null;
  /** Claude Code sessions the bot started so far in this reply. */
  codeSessions?: CodeSessionRef[];
};

export type ConversationDetail = {
  id: string;
  kind: ConversationKind;
  title: string | null;
  /** A colleague's assistant writing for them: who it writes for (person-relay.ts). */
  onBehalfOf?: string | null;
  /** A group's (a project's) one-line description. */
  description: string | null;
  /** A project's emoji; null = a folder. */
  emoji: string | null;
  /** A group's logo; null = its participants' faces. */
  image: string | null;
  /** The project a discussion belongs to; null for a project, a direct conversation. */
  parentId: string | null;
  /** A discussion kept in its project's sidebar whatever its activity. */
  pinned: boolean;
  /** A discussion put away in its project's archive. */
  archived: boolean;
  /** A project's page (status, lead, context, links, bot access); null on anything else. */
  project: ProjectInfo | null;
  createdBy: string | null;
  members: Person[];
  agents: AgentSummary[];
  turns: ActiveTurn[];
};

export type Author =
  | { kind: "user"; id: string; name: string; image: string | null }
  | { kind: "agent"; id: string; name: string; avatar: AgentAvatarSpec }
  | null;

export type Attachment = { id: string; name: string; mime: string; size: number };

/** Snapshot of the message being answered, frozen at send time. */
export type ReplyTo = { id: string; authorName: string; text: string; attachment?: Pick<Attachment, "id" | "name" | "mime"> };

/** A routine is designated by its Hermes job id; its name is only for display. */
/** In a group, `agentId` is the bot whose skill was picked. */
export type Invocation = { kind: "skill" | "mcp"; name: string; agentId?: string } | { kind: "routine"; id: string; name: string };

export const invocationKey = (v: Invocation) =>
  v.kind === "routine" ? `routine:${v.id}` : v.agentId ? `${v.kind}:${v.agentId}:${v.name}` : `${v.kind}:${v.name}`;

/** Multiple-choice question asked by a bot (```choices``` block in its reply). */
export type Choices = { question: string; hint?: string; options: { label: string; description?: string }[] };

export type McpRequest = {
  configuredEnv?: string[];
  id: string;
  name: string;
  title: string;
  description: string;
  transport: "remote" | "stdio";
  url: string | null;
  command: string | null;
  env: import("@agora/core").McpEnvField[];
  auth: "none" | "header" | "oauth";
  docsUrl: string | null;
  status: "pending" | "approved" | "authorizing" | "installed" | "rejected";
  error: string | null;
  tools: string[] | null;
  agentId: string | null;
  conversationId: string | null;
  createdAt: string;
  canDecide: boolean;
  canConnect: boolean;
  /** Integration type (known or guessed from the name). */
  type: IntegrationType;
  /** OAuth: address to declare when registering a client by hand with the provider. */
  redirectUri: string | null;
};

/** One of the app's own integrations (Settings › Integrations); secret values come redacted. */
export type AppIntegration = {
  id: "resend" | "logodev" | "googlemaps" | "github";
  source: "app" | "env" | null;
  values: Record<string, string>;
};

/** What the chat needs to draw brand logos. */
export type Brands = {
  /** logo.dev is set up: logos are served by the API (/integrations/logo). */
  logos: boolean;
  /** Google Maps is set up: maps of places are served by the API (/integrations/map). */
  maps?: boolean;
  /** Known MCP servers, with the brand's domain when their URL gives it. */
  servers: Record<string, string | null>;
};

/** Form posted by a bot (```questions``` block in its reply). */
export type Questions = {
  title?: string;
  questions: { label: string; hint?: string; type: "single" | "multi" | "text"; options: { label: string; description?: string }[]; required: boolean }[];
};

export type SkillRequest = {
  id: string;
  /** `install`: from the hub, for the bot; `create`: written by the bot (its SKILL.md in `content`), for every bot. */
  kind: "install" | "create";
  identifier: string;
  name: string;
  reason: string;
  description: string;
  category: string | null;
  content: string | null;
  status: "pending" | "installing" | "installed" | "rejected";
  error: string | null;
  agentId: string | null;
  conversationId: string | null;
  createdAt: string;
  canDecide: boolean;
};

export type MailRequest = {
  id: string;
  agentId: string;
  agentName: string;
  sender: string;
  senderName: string | null;
  subject: string;
  attachments: string[];
  /** The receiving server checked the sender's address. */
  verified: boolean;
  status: "pending" | "accepted" | "refused";
  decidedBy: string | null;
  decidedAt: string | null;
  /** Its sender's mail now reaches the agent without waiting. */
  alwaysAccepted: boolean;
  createdAt: string;
};

/** Settings › the agent › Mails. */
export type AgentMailState = {
  senders: { address: string; addedBy: string | null; createdAt: string }[];
  pending: { id: string; sender: string; senderName: string | null; subject: string; createdAt: string }[];
};

export type BotRequest = {
  id: string;
  /** `agentId` once the bot exists. */
  bots: { name: string; role: string | null; mission: string | null; avatar: AgentAvatarSpec; agentId: string | null }[];
  reason: string;
  status: "pending" | "creating" | "created" | "rejected";
  error: string | null;
  conversationId: string | null;
  createdAt: string;
  canDecide: boolean;
};

export type Message = {
  id: string;
  kind: "user" | "bot" | "event";
  text: string;
  data: {
    turn?: import("@agora/core").ReplyTurn;
    tools?: { name: string; status: string }[];
    /** Approvals granted or denied during the turn. */
    approvals?: { command: string; choice: string; by: string | null }[];
    attachments?: Attachment[];
    invocations?: Invocation[];
    choices?: Choices;
    questions?: Questions;
    mentions?: string[];
    /** MCP connector request issued by the bot (request id). */
    mcpRequest?: string;
    /** Skill request issued by the bot (request id). */
    skillRequest?: string;
    /** Bots the bot asked to create (request id). */
    botRequest?: string;
    /** A mail from an unknown sender that waits for a decision (its id). */
    mailRequest?: string;
    /** "email": a mail sent to the agent's address; `email.from` when it's someone else's mail this person let in. */
    via?: string;
    email?: { subject: string; from?: string };
    replyTo?: ReplyTo;
    /** Forwarded message: its original author. */
    forwarded?: { authorName: string };
    /** System message parameters, rendered in the reader's language. */
    event?: ConversationEvent;
    /** Claude Code sessions the bot started during this reply, and where. */
    codeSessions?: CodeSessionRef[];
    /** Views of connector data shown by the bot (```view``` block). */
    views?: ViewBlock[];
    /** HTML mockups written by the bot (```preview``` block), kept as files of `attachments`. */
    previews?: PreviewRef[];
    /** The page its browser was left on (a window in the message); `handoff`: what it asked the person to do in it. */
    browser?: { url: string; title?: string; handoff?: string };
    /** Employee's answer to a draft the bot showed. */
    viewAction?: ViewAction;
    /** The simple interface: an inbox item their assistant brings to the chat. */
    relay?: import("@agora/core").InboxRelay;
    /** A routine's result: the routine it comes from (a grey line above it). */
    routine?: import("@agora/core").RoutineRunRef;
    /** Tasks and routines the bot shows as a card (ids). */
    tasks?: string[];
    routines?: string[];
    /** Written in the video editor: the moment of the video it is about. */
    video?: import("@agora/core").StoredVideoRef;
    /** Starts from a video template. */
    template?: import("@agora/core").TemplateRef;
  } | null;
  createdAt: string;
  author: Author;
};

/** A model the picker offers; `efforts` and `fast`: what can be chosen with it (ReasoningPicker). */
export type PickerModel = { id: string; reasoning: boolean; label?: string; description?: string; efforts?: string[]; fast?: boolean };

export type ModelOptions = {
  provider: string;
  defaultModel: string;
  models: PickerModel[];
  /** Other providers signed in on Hermes, usable for this thread. */
  others: { provider: string; models: PickerModel[] }[];
  /** Is the profile's default model allowed for this employee? */
  defaultAllowed: boolean;
  /** Model chosen for this conversation (null = the agent's). */
  selected?: string | null;
  /** Provider of the chosen model ("claude-code", "codex": the subscription engines). */
  selectedProvider?: string | null;
  /** Claude Code engine, offered only to the subscription holder. */
  claudeCode?: SubscriptionModels | null;
  /** Codex engine, offered only to the subscription holder. */
  codex?: SubscriptionModels | null;
  /** Effort chosen with the model (null: the model's default). */
  effort?: string | null;
  /** Its fast mode. */
  fast?: boolean;
};

/** Models of a subscription engine (Claude Code, Codex), under its own heading in the picker. */
export type SubscriptionModels = {
  provider: string;
  label: string;
  models: PickerModel[];
};

export type Toolset = {
  name: string;
  label: string;
  description: string;
  enabled: boolean;
  configured: boolean;
  tools: string[];
  /** Gives the server to whoever talks to the agent: off by default, turned on only after a warning. */
  risky?: boolean;
};

/** A bot's trigger, without its address: only its creation returns that. */
export type { BotWebhook } from "@agora/core";

export type Skill = { name: string; description: string; category?: string; enabled: boolean; provenance?: string };

export type HubSkill = { name: string; description: string; source: string; identifier: string; trust_level?: string };

export type McpServer = {
  name: string;
  transport?: string;
  url?: string;
  command?: string;
  enabled?: boolean;
  auth?: string;
  /** `plugin`: declared by a Hermes plugin, configured there and not from the app. */
  source?: "config" | "plugin";
  /** Integration type; `typeSet` false = guessed, never chosen by an admin. */
  type: IntegrationType;
  typeSet: boolean;
};

/** Server from the official MCP registry, already translated into Hermes config by the API. */
export type RegistryMcp = {
  id: string;
  name: string;
  hermesName: string;
  description: string;
  url?: string;
  verified: boolean;
  transport: "remote" | "stdio";
  bearer: boolean;
  env: { name: string; description?: string; required: boolean; secret: boolean }[];
  command?: string;
};

export type McpCatalogEntry = {
  name: string;
  description: string;
  transport: string;
  auth_type?: string;
  required_env: (string | { name: string; description?: string })[];
  post_install?: string;
  installed: boolean;
  enabled: boolean;
};

export type Plugin = { name: string; status: string; version?: string; description?: string; source?: string };

export type PluginIndexEntry = { name: string; description?: string; identifier?: string; repo?: string; url?: string };

export const attachmentUrl = (id: string, download = false) => `/api/attachments/${encodeURIComponent(id)}${download ? "?download" : ""}`;

/** The file is the body, streamed by the browser from disk: a video doesn't have to fit in memory. */
export async function uploadAttachment(conversationId: string, file: File, signal?: AbortSignal) {
  const res = await fetch(`/api/conversations/${encodeURIComponent(conversationId)}/attachments`, {
    method: "POST",
    credentials: "include",
    headers: { ...localeHeader(), "Content-Type": file.type || "application/octet-stream", "X-Agora-Filename": encodeURIComponent(file.name) },
    body: file,
    signal,
  });
  if (!res.ok) throw new ApiError(res.status, await res.text());
  return (await res.json()) as Attachment;
}

export type AdminUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  image: string | null;
  username: string | null;
  title: string;
  agents: string[];
  /** Interface an admin gave them (@agora/core isSimple). */
  uiMode: import("@agora/core").UiMode;
  /** Model their conversations start on (`provider::model`); null = each bot's own. */
  defaultModel: string | null;
  /** When they joined (ISO). */
  createdAt: string;
  twoFactorEnabled: boolean;
};

export type AdminInvitation = {
  id: string;
  email: string;
  role: "admin" | "user";
  uiMode: import("@agora/core").UiMode;
  expiresAt: string;
  createdAt: string;
};

/** Invitation send response: without email configured, the link must be passed on by hand. */
export type InvitationSent = { sent: boolean; link: string | null; error?: string };

/** Uploads the (already cropped) photo of the signed-in account. */
export async function uploadAvatar(image: Blob, path = "/me/avatar") {
  const res = await fetch(`/api${path}`, { method: "PUT", credentials: "include", headers: { "Content-Type": image.type, ...localeHeader() }, body: image });
  if (!res.ok) throw new ApiError(res.status, ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? tr(messages).avatarUploadFailed);
  return (await res.json()) as { image: string };
}

export type AdminModels = {
  /** Providers signed in on the agents' Hermes profiles, and Claude Code's, with their models. */
  providers: {
    provider: string;
    models: { id: string; reasoning: boolean; label?: string }[];
    /** Only this employee can use it (Claude Code: personal subscription). */
    onlyFor: string | null;
  }[];
  /** Each employee's default model (`provider::model`), when an admin set one. */
  defaults: Record<string, string>;
  /** Forbidden models (`provider::model`) per employee. */
  blocked: Record<string, string[]>;
  /** Profiles whose models Hermes could not provide. */
  unreachable: number;
};

export type AdminAgent = {
  id: string;
  name: string;
  hermesProfile: string;
  avatarShape: AvatarShape;
  avatarColor: string;
  /** The default agent (one at most). */
  master?: boolean;
  /** Its mail address before the instance's inbound domain; null until it has named itself. */
  mailbox?: string | null;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Interface language, so the API answers errors and messages in it. */
export const localeHeader = () => ({ "X-Agora-Locale": getLocale() });

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...localeHeader(), ...init?.headers },
  });
  if (!res.ok) {
    const body = await res.text();
    let message = body;
    try {
      message = JSON.parse(body).error ?? body;
    } catch {}
    // The organization started requiring two-step verification during this session.
    if (res.status === 403 && message === "two_factor_required") window.location.assign("/two-factor");
    throw new ApiError(res.status, message);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const conversationPath = (id: string, rest = "") => `/conversations/${encodeURIComponent(id)}${rest}`;

/** Sends a message; bot replies then arrive through the realtime stream. */
export const sendMessage = (
  conversationId: string,
  input: { text: string; attachmentIds: string[]; invocations: Invocation[]; mentions: string[]; replyTo?: string; viewAction?: ViewAction; video?: import("@agora/core").VideoRef; templateId?: string },
) => api<Message>(conversationPath(conversationId, "/messages"), { method: "POST", body: JSON.stringify(input) });

/** A video template, as the library shows it. */
export type VideoTemplate = {
  id: string;
  name: string;
  sourceName: string;
  title: string | null;
  conversationId: string | null;
  attachmentId: string | null;
  variables: (import("@agora/core").VideoVariable & { variable: boolean })[];
  formats: string[];
  duration: number;
  poster: string | null;
  createdAt: string;
  author: string | null;
  canDelete: boolean;
};

export const createVideoTemplate = (input: {
  name: string;
  conversationId: string;
  attachmentId: string;
  variables: VideoTemplate["variables"];
  formats: string[];
  duration: number;
  poster?: string;
}) => api<VideoTemplate>("/video-templates", { method: "POST", body: JSON.stringify(input) });

export const deleteVideoTemplate = (id: string) => api<void>(`/video-templates/${encodeURIComponent(id)}`, { method: "DELETE" });

/** /new and /compact: the bot starts over on a new Hermes session (with a summary for /compact). */
export const sessionCommand = (conversationId: string, action: "new" | "compact") =>
  api<void>(conversationPath(conversationId, "/session"), { method: "POST", body: JSON.stringify({ action }) });

/** /retry: the bot answers the employee's last message again. */
export const retryLast = (conversationId: string) => api<{ turnId: string }>(conversationPath(conversationId, "/retry"), { method: "POST" });

/** A pinned message, or one of its files. */
export type Pin = { id: string; pinnedAt: string; pinnedBy: string | null; message: Message; attachment: Attachment | null };

/** What a pin points to: a message, or one of its files. */
export type PinTarget = { messageId: string; attachmentId?: string };

export const setPinned = (conversationId: string, target: PinTarget, pinned: boolean) =>
  api<void>(conversationPath(conversationId, "/pins"), { method: pinned ? "POST" : "DELETE", body: JSON.stringify(target) });

/** Deletes a message for every member: one of your own, or a bot's. */
export const deleteMessage = (conversationId: string, messageId: string) =>
  api<void>(conversationPath(conversationId, `/messages/${encodeURIComponent(messageId)}`), { method: "DELETE" });

/** Forwards a message to other conversations; its files are copied. */
export const forwardMessage = (conversationId: string, messageId: string, conversationIds: string[]) =>
  api<{ ids: string[] }>(conversationPath(conversationId, `/messages/${encodeURIComponent(messageId)}/forward`), {
    method: "POST",
    body: JSON.stringify({ conversationIds }),
  });
