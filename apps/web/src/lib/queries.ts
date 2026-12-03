import { queryOptions } from "@tanstack/react-query";
import { mergeMessages, type CodeMergeMethod, type QueuedMessageDto, type GitHubMergeRequestDto, type GitHubPullRequest, type VaultItem, type VaultItemSecret, type VaultRequestDto, type VaultSummary } from "@agora/core";
import {
  api,
  conversationPath,
  type AdminAgent,
  type AdminInvitation,
  type AdminModels,
  type AdminUser,
  type AgentProfile,
  type AgentSummary,
  type Brands,
  type ConversationDetail,
  type ConversationSummary,
  type Digest,
  type Inbox,
  type PendingMail,
  type Message,
  type ModelOptions,
  type Person,
  type Pin,
  type PlanLimits,
  type Skill,
  type Task,
  type UserProfile,
} from "./api";

/** logo.dev key and MCP servers' domains; changes rarely. */
export const brandsQuery = queryOptions({
  queryKey: ["brands"],
  queryFn: () => api<Brands>("/integrations/brands"),
  staleTime: 5 * 60_000,
});

export const agentsQuery = queryOptions({
  queryKey: ["agents"],
  queryFn: () => api<AgentSummary[]>("/agents"),
});

/** The master agent and the proactive ones, whose orbs are marked (lib/agent-marks.ts). */
export const agentMarksQuery = queryOptions({
  queryKey: ["agents", "marks"],
  queryFn: () => api<{ master: string | null; proactive: string[] }>("/agents/marks"),
  staleTime: 60_000,
});

/** Rate limits of the coding subscriptions installed on the machine (sidebar); the API caches them. */
export const planLimitsQuery = queryOptions({
  queryKey: ["usage", "plans"],
  queryFn: () => api<{ plans: PlanLimits[] }>("/usage/plans"),
  staleTime: 60_000,
  refetchInterval: 2 * 60_000,
});

/** Latest morning recap, or null before the first one. */
export const digestQuery = queryOptions({
  queryKey: ["digest"],
  queryFn: () => api<Digest | null>("/digest"),
  staleTime: 10 * 60_000,
});

/** Your inbox; `unread`: unread items only. The unread count comes with both. */
export const inboxQuery = (unread = false) =>
  queryOptions({
    queryKey: ["inbox", unread ? "unread" : "all"],
    queryFn: () => api<Inbox>(`/inbox${unread ? "?unread=1" : ""}`),
  });

/** Mails that wait for someone's decision, from the agents they can use (the Accueil). */
export const pendingMailsQuery = queryOptions({
  queryKey: ["mail-requests"],
  queryFn: () => api<PendingMail[]>("/mail-requests"),
  refetchInterval: 60_000,
});

export const conversationsQuery = queryOptions({
  queryKey: ["conversations"],
  queryFn: () => api<ConversationSummary[]>("/conversations"),
});

export const conversationQuery = (id: string) =>
  queryOptions({
    queryKey: ["conversation", id],
    queryFn: () => api<ConversationDetail>(conversationPath(id)),
  });

export const messagesQuery = (conversationId: string) =>
  queryOptions({
    queryKey: ["messages", conversationId],
    queryFn: async ({ client, queryKey, signal }) => {
      const before = client.getQueryData<Message[]>(queryKey) ?? [];
      const fresh = await api<Message[]>(conversationPath(conversationId, "/messages"), { signal });
      return mergeMessages(fresh, client.getQueryData<Message[]>(queryKey), before);
    },
  });

/** Your messages waiting for the conversation's bots to finish (kept current by "queue.updated"). */
export const queueQuery = (conversationId: string) =>
  queryOptions({
    queryKey: ["queue", conversationId],
    queryFn: () => api<QueuedMessageDto[]>(conversationPath(conversationId, "/queue")),
  });

export const pinsQuery = (conversationId: string) =>
  queryOptions({
    queryKey: ["pins", conversationId],
    queryFn: () => api<Pin[]>(conversationPath(conversationId, "/pins")),
  });

/** Colleagues to write to. */
export const usersQuery = queryOptions({
  queryKey: ["users"],
  queryFn: () => api<Person[]>("/users"),
  staleTime: 60_000,
});

export const userProfileQuery = (id: string) =>
  queryOptions({
    queryKey: ["user", id],
    queryFn: () => api<UserProfile>(`/users/${encodeURIComponent(id)}`),
    staleTime: 60_000,
  });

export const agentProfileQuery = (id: string) =>
  queryOptions({
    queryKey: ["agent", id],
    queryFn: () => api<AgentProfile>(`/agents/${encodeURIComponent(id)}`),
    staleTime: 60_000,
  });

/** What a bot is doing right now in your conversations, and the routines it runs there. */
export type AgentActivity = {
  turns: { conversationId: string; requestedBy: string | null; tool: string | null; startedAt: string | null }[];
  /** Turns underway in conversations you're not in. */
  elsewhere: number;
  routines: (Routine & { conversationId: string })[];
};

export const agentActivityQuery = (id: string) =>
  queryOptions({
    queryKey: ["agent", id, "activity"],
    queryFn: () => api<AgentActivity>(`/agents/${encodeURIComponent(id)}/activity`),
    // The tool in use changes during a turn: follow it while the bot works.
    refetchInterval: (q) => (q.state.data?.turns.length ? 3_000 : false),
  });

/** Tasks a bot created. */
export const agentTasksQuery = (agentId: string) =>
  queryOptions({
    queryKey: ["tasks", "agent", agentId],
    queryFn: () => api<Task[]>(`/tasks?${new URLSearchParams({ agent: agentId })}`),
  });

/** One task, cited in a message. */
export const taskQuery = (id: string) =>
  queryOptions({
    queryKey: ["tasks", "one", id],
    queryFn: () => api<Task>(`/tasks/${encodeURIComponent(id)}`),
    retry: false,
  });

/** Tasks someone works on or created. */
export const tasksQuery = (userId: string) =>
  queryOptions({
    queryKey: ["tasks", userId],
    queryFn: () => api<Task[]>(`/tasks?${new URLSearchParams({ user: userId })}`),
  });

export const adminUsersQuery = queryOptions({
  queryKey: ["admin", "users"],
  queryFn: () => api<AdminUser[]>("/admin/users"),
});

export const adminInvitationsQuery = queryOptions({
  queryKey: ["admin", "invitations"],
  queryFn: () => api<AdminInvitation[]>("/admin/invitations"),
});

export const adminAgentsQuery = queryOptions({
  queryKey: ["admin", "agents"],
  queryFn: () => api<AdminAgent[]>("/admin/agents"),
});

/** A bot's Hermes skills (enabled or not), as the agent page and the marketplace show them. */
export const agentSkillsQuery = (agentId: string) =>
  queryOptions({
    queryKey: ["hermes", "skills", agentId],
    queryFn: () => api<Skill[]>(`/admin/hermes/agents/${agentId}/skills`),
  });

export const adminModelsQuery = queryOptions({
  queryKey: ["admin", "models"],
  queryFn: () => api<AdminModels>("/admin/models"),
});

/** AI provider known to Hermes: configurable by API key (keyEnv) or already signed in on the server. */
export type AiProvider = { slug: string; name: string; keyEnv: string | null; configured: boolean; models: string[] };

export const providersQuery = queryOptions({
  queryKey: ["admin", "providers"],
  queryFn: () => api<{ current: { provider: string; model: string }; providers: AiProvider[] }>("/admin/hermes/providers"),
});

export const modelsQuery = (conversationId: string) =>
  queryOptions({
    queryKey: ["models", conversationId],
    queryFn: () => api<ModelOptions>(conversationPath(conversationId, "/models")),
    staleTime: 5 * 60_000,
  });

export type Routine = {
  id: string;
  name: string;
  cron: string | null;
  schedule: string;
  nextRunAt: string | null;
  enabled: boolean;
};

export const routinesQuery = (conversationId: string) =>
  queryOptions({
    queryKey: ["routines", conversationId],
    queryFn: () => api<Routine[]>(conversationPath(conversationId, "/routines")),
  });

/** /context: how full the bot's current session is (session null: nothing sent yet, or Claude Code / Codex). */
export type SessionContext = {
  engine: "hermes" | "claude-code" | "codex";
  model: string | null;
  generation: number;
  /** /compact summary still waiting for the next message. */
  compacted: boolean;
  session: {
    model: string | null;
    messages: number;
    tokens: number;
    window: number | null;
    autoCompressions: number;
    totals: { input: number; output: number; cacheRead: number };
  } | null;
};

export const contextQuery = (conversationId: string) =>
  queryOptions({
    queryKey: ["context", conversationId],
    queryFn: () => api<SessionContext>(conversationPath(conversationId, "/context")),
  });

export type Commands = {
  /** In a group, every bot's skills, tagged with the bot. */
  skills: { name: string; description: string; category?: string; agentId?: string }[];
  mcp: { name: string; description: string }[];
};

export const commandsQuery = (conversationId: string) =>
  queryOptions({
    queryKey: ["commands", conversationId],
    queryFn: () => api<Commands>(conversationPath(conversationId, "/commands")),
    staleTime: 60_000,
  });

/** Your vault (Coffre-fort), as a list of one. */
export const vaultsQuery = queryOptions({
  queryKey: ["vaults"],
  queryFn: () => api<VaultSummary[]>("/vaults"),
});

/** A vault's items, without their secrets. */
export const vaultItemsQuery = (vaultId: string) =>
  queryOptions({
    queryKey: ["vaults", vaultId, "items"],
    queryFn: () => api<VaultItem[]>(`/vaults/${encodeURIComponent(vaultId)}/items`),
  });

/** Items colleagues shared with the organization, without their secrets. */
export const sharedVaultItemsQuery = queryOptions({
  queryKey: ["vaults", "shared-items"],
  queryFn: () => api<VaultItem[]>("/vaults/shared-items"),
});

/** An item's secrets, fetched for Afficher / Copier: never kept in the cache once nothing shows them. */
export const vaultSecretQuery = (vaultId: string, itemId: string) =>
  queryOptions({
    queryKey: ["vaults", vaultId, "items", itemId, "secret"],
    queryFn: () => api<VaultItemSecret>(`/vaults/${encodeURIComponent(vaultId)}/items/${encodeURIComponent(itemId)}/reveal`, { method: "POST" }),
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });

/** A bot asking to use a login, shown as a card in the thread; followed while it waits for an answer. */
export const vaultRequestQuery = (id: string) =>
  queryOptions({
    queryKey: ["vault-request", id],
    queryFn: () => api<VaultRequestDto>(`/vaults/requests/${encodeURIComponent(id)}`),
    refetchInterval: (q) => (q.state.data?.status === "pending" ? 3_000 : false),
  });

/** `owner/name#41`'s path under /api/github/pulls. */
const pullPath = (repo: string, number: number) => `/github/pulls/${repo.split("/").map(encodeURIComponent).join("/")}/${number}`;

/**
 * A pull request read on its own (a link pasted in a message, a bot's merge request): its state, CI
 * and review. Followed while its checks run; a 404 (no GitHub token, unknown PR) isn't retried.
 */
export const githubPullQuery = (repo: string, number: number) =>
  queryOptions({
    queryKey: ["github-pull", repo, number],
    queryFn: () => api<GitHubPullRequest>(pullPath(repo, number)),
    staleTime: 30_000,
    retry: false,
    refetchInterval: (q) => (q.state.data?.state === "open" && q.state.data.checks?.state === "pending" ? 30_000 : false),
  });

/** Merges a pull request read on its own (admins, and the people who can use code sessions). */
export const mergeGithubPull = (repo: string, number: number, method: CodeMergeMethod) =>
  api<GitHubPullRequest>(`${pullPath(repo, number)}/merge`, { method: "POST", body: JSON.stringify({ method }) });

/** A bot asking to merge a pull request, shown as a card in the thread; followed while it waits for an answer. */
export const githubMergeRequestQuery = (id: string) =>
  queryOptions({
    queryKey: ["github-merge-request", id],
    queryFn: () => api<GitHubMergeRequestDto>(`/github/merge-requests/${encodeURIComponent(id)}`),
    refetchInterval: (q) => (q.state.data?.status === "pending" ? 3_000 : false),
  });
