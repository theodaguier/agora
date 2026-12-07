/**
 * Coffre-fort: logins, payment cards and contact details kept for people and their bots.
 * Each person has one vault, read by all their bots but those they exclude. An item is shared with the
 * whole organization (`shared`) or with chosen colleagues (`sharedWith`), people and their bots, its
 * secrets staying visible to its owner only. Bots never see a card's number or security code, and use a
 * login's password only once the person agrees (each time, or once and for all for that bot).
 */
export type VaultKind = "personal";
export type VaultItemKind = "login" | "card" | "contact";
export const VAULT_ITEM_KINDS: VaultItemKind[] = ["login", "card", "contact"];

export type VaultSummary = {
  id: string;
  name: string;
  kind: VaultKind;
  counts: Record<VaultItemKind, number>;
  /** Bots that may NOT read it; every other bot may, new ones included. */
  excludedAgentIds: string[];
};

/** An item without its secrets: login {username}, card {holder, brand, last4, expiry}, contact {name, email, phone, address, company}. */
export type VaultItem = {
  id: string;
  vaultId: string;
  kind: VaultItemKind;
  title: string;
  website: string | null;
  fields: Record<string, string>;
  /** A note is sealed with the secrets: this only says there is one to reveal. */
  hasNotes: boolean;
  /** Usable by the whole organization; its secrets stay its owner's. */
  shared: boolean;
  /** Usable by these colleagues only (ids; empty when `shared` or private). Only its owner sees it. */
  sharedWith: string[];
  /** Bots the viewer lets use this login without asking (their own standing permissions). */
  grants: { agentId: string; agentName: string }[];
  /** Someone else's shared item: who owns it (absent for the viewer's own items). */
  owner?: { id: string; name: string };
  updatedAt: string;
};

export type VaultItemSecret = { password?: string; number?: string; cvc?: string; notes?: string };

export type VaultItemInput = {
  kind: VaultItemKind;
  title: string;
  website?: string | null;
  fields: Record<string, string>;
  secret: VaultItemSecret;
  shared?: boolean;
  sharedWith?: string[];
};

export type VaultRequestStatus = "pending" | "approved" | "denied" | "expired";
/** `use`: a login already in the vault. `ask`: one the bot doesn't have, the person types it on the card. */
export type VaultRequestKind = "use" | "ask";

/** A bot (or a code session) asking for a login, shown as a card in the conversation. */
export type VaultRequestDto = {
  id: string;
  kind: VaultRequestKind;
  status: VaultRequestStatus;
  /** Null: a code session its person started themself, named by `agentName` (no « don't ask again »). */
  agentId: string | null;
  agentName: string;
  /** `ask`: no item (`id` null) until the person saved the login; its title is then the site's name. */
  item: { id: string | null; title: string; website: string | null; username?: string };
  vaultName: string;
  /** `ask`, pending, for its requester: the vaults the login can be saved in (their own, when the bot may read it). */
  vaults?: { id: string; name: string; kind: VaultKind }[];
  reason: string;
  /** The person who started the turn: the only one who can answer. */
  requestedBy: string | null;
  createdAt: string;
};
