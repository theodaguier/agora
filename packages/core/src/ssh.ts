/**
 * Machines SSH (apps/api ssh.ts): remote machines an admin declares once, that every bot and every
 * code session can reach. Agora makes an ed25519 key for each machine and keeps its private half
 * sealed; the admin adds the public half to the machine's authorized_keys. The machine's host key
 * is pinned at the first successful test.
 */

/** A machine's name, as the agents type it (`ssh <name>`): lowercase, digits, dashes. */
export const SSH_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;

export type SshHostDto = {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  /** What it is for, shown to the agents. */
  description: string;
  /** The line to add to the machine's ~/.ssh/authorized_keys. */
  publicKey: string;
  /** SHA256 fingerprint of the pinned host key; null until the first successful test. */
  hostKeyFingerprint: string | null;
  /** Bots that may not use it; every other bot may. */
  excludedAgentIds: string[];
  /** Code sessions may run on it, in worktrees its Orca makes. */
  codeSessions: boolean;
  /** What it has for them, as last checked (null: never checked). */
  codeTools: CodeMachineTools | null;
  lastUsedAt: string | null;
  createdAt: string;
};

/**
 * What a machine has for code sessions: the version of each agent CLI and of Orca (null: absent),
 * and whether Orca's runtime answers (it makes the sessions' worktrees).
 */
export type CodeMachineTools = {
  git: string | null;
  claude: string | null;
  codex: string | null;
  cursor: string | null;
  orca: string | null;
  orcaReady: boolean;
  checkedAt: string;
};

export type SshTestResult = { ok: true; fingerprint: string } | { ok: false; error: string };

/**
 * Whether the server answers on its address, without Agora's key: a TCP connection and the SSH banner
 * it sends (SSH-2.0-OpenSSH_9.6…). Says the machine is up, not that Agora may log in (that is the test).
 */
export type SshProbe = { online: true; banner: string; latencyMs: number } | { online: false; error: string };

export type SshLogEntry = {
  id: string;
  agentId: string | null;
  agentName: string | null;
  /** The person whose turn it was, if any. */
  userName: string | null;
  /** The command run; null when the run opened the machine for a code session (its commands aren't seen). */
  command: string | null;
  exitCode: number | null;
  at: string;
};

/** Where a machine is reached, as a list says it: user@host, the port only when it isn't 22. */
export const sshAddress = (h: Pick<SshHostDto, "username" | "host" | "port">) => `${h.username}@${h.host}${h.port !== 22 ? `:${h.port}` : ""}`;

/** The command that adds a machine's key to its authorized_keys, run on the machine. */
export const sshAuthorizeCommand = (publicKey: string) =>
  `mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo '${publicKey}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys`;
