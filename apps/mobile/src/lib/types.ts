import type { ConversationEvent, ProjectInfo, ProjectStatus } from "@agora/core";

/* The API's shapes, as in apps/web/src/lib/api.ts (same names). */

export type AvatarShape = "bean" | "pill" | "triangle" | "shield" | "circle" | "cloud" | "drop";

export type AgentAvatarSpec = { shape: AvatarShape; color: string };

export type AgentSummary = {
  id: string;
  name: string;
  avatar: AgentAvatarSpec;
  onboarding?: boolean;
  /** The default agent: it answers when nobody picked one. */
  master?: boolean;
  /** When it last wrote in your conversations (GET /agents only). */
  lastMessageAt?: string | null;
  /** What it is for, from its SOUL.md (GET /agents only). */
  role?: string | null;
};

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
  createdAt: string;
  currentTask: { id: string; title: string; status: TaskStatus } | null;
};

export type ConversationKind = "direct" | "group";

/** Sidebar row. */
export type ConversationSummary = {
  id: string;
  kind: ConversationKind;
  title: string | null;
  /** A group's (a project's) one-line description. */
  description: string | null;
  /** A group's logo; null = its participants' faces. */
  image: string | null;
  /** The project a discussion belongs to; null for a project, a direct conversation. */
  parentId: string | null;
  /** A discussion kept at the top of its project whatever its activity. */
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

export type TaskStatus = "todo" | "in_progress" | "done";

export type Task = {
  id: string;
  title: string;
  status: TaskStatus;
  assignees: { id: string; name: string; image: string | null; current: boolean }[];
};

/** The signed-in account, from Better Auth's session. */
export type SessionUser = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: string | null;
  twoFactorEnabled?: boolean | null;
  /** Interface an admin gave the account (@agora/core isSimple). */
  uiMode?: string | null;
};

/* ---------- Conversation ---------- */

/** Approval requested by the agent during its turn (sensitive command, question from an MCP server). */
export type PendingApproval = { id: string; command: string; description: string; choices: ("once" | "session" | "always" | "deny")[] };

/** Bot reply being written. */
export type ActiveTurn = {
  turnId: string;
  agentId: string;
  requestedBy: string | null;
  text: string;
  tools: { name: string; status: string }[];
  approval?: PendingApproval | null;
  /** Claude Code sessions the bot started so far, and where. */
  codeSessions?: import("@agora/core").CodeSessionRef[];
};

export type ConversationDetail = {
  id: string;
  kind: ConversationKind;
  title: string | null;
  /** A colleague's assistant writing for them: who it writes for (person-relay.ts). */
  onBehalfOf?: string | null;
  /** A group's (a project's) one-line description. */
  description: string | null;
  /** A group's logo; null = its participants' faces. */
  image: string | null;
  /** The project a discussion belongs to; null for a project, a direct conversation. */
  parentId: string | null;
  /** A discussion kept at the top of its project whatever its activity. */
  pinned: boolean;
  /** A discussion put away in its project's archive. */
  archived: boolean;
  /** A project's page; null on anything else. */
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

/** In a group, `agentId` is the bot whose skill was picked. A routine is designated by its Hermes job id. */
export type Invocation = { kind: "skill" | "mcp"; name: string; agentId?: string } | { kind: "routine"; id: string; name: string };

export const invocationKey = (v: Invocation) =>
  v.kind === "routine" ? `routine:${v.id}` : v.agentId ? `${v.kind}:${v.agentId}:${v.name}` : `${v.kind}:${v.name}`;

/** Multiple-choice question asked by a bot (```choices``` block in its reply). */
export type Choices = { question: string; hint?: string; options: { label: string; description?: string }[] };

/** Form posted by a bot (```questions``` block in its reply). */
export type Questions = {
  title?: string;
  questions: { label: string; hint?: string; type: "single" | "multi" | "text"; options: { label: string; description?: string }[]; required: boolean }[];
};

export type McpRequest = {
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
  type: import("@agora/core").IntegrationType;
  /** OAuth callback to declare in the service when using one's own OAuth client. */
  redirectUri?: string | null;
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
    tools?: { name: string; status: string }[];
    /** Approvals granted or denied during the turn. */
    approvals?: { command: string; choice: string; by: string | null }[];
    /** The reply's turn, for a bot's message: who asked for it (the turn's requestedBy). */
    turn?: import("@agora/core").ReplyTurn;
    /** Claude Code sessions the bot started during this reply, and where. */
    codeSessions?: import("@agora/core").CodeSessionRef[];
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
    replyTo?: ReplyTo;
    /** Forwarded message: its original author. */
    forwarded?: { authorName: string };
    /** System message parameters, rendered in the reader's language. */
    event?: import("@agora/core").ConversationEvent;
    /** Views of connector data shown by the bot (```view``` block). */
    views?: import("@agora/core").ViewBlock[];
    /** HTML mockups written by the bot (```preview``` block), kept as files of `attachments`. */
    previews?: import("@agora/core").PreviewRef[];
    /** Employee's answer to a draft the bot showed. */
    viewAction?: import("@agora/core").ViewAction;
    /** The simple interface: an inbox item their assistant brings to the chat. */
    relay?: import("@agora/core").InboxRelay;
    /** A routine's result: the routine it comes from (a grey line above it). */
    routine?: import("@agora/core").RoutineRunRef;
    /** Tasks and routines the bot shows as a card (ids). */
    tasks?: string[];
    routines?: string[];
  } | null;
  createdAt: string;
  author: Author;
};

/** A pinned message, or one of its files. */
export type Pin = { id: string; pinnedAt: string; pinnedBy: string | null; message: Message; attachment: Attachment | null };

/** What a pin points to: a message, or one of its files. */
export type PinTarget = { messageId: string; attachmentId?: string };

/** Models offered for a conversation (the composer's picker). */
/** A model the picker offers; `efforts` and `fast`: what can be chosen with it (components/reasoning-rows.tsx). */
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
