import { askLogin, botRequestStatus, botSearch, requestLogin, REQUEST_TTL_MS, VaultError, type VaultTurn } from "./vaults";

/**
 * The Coffre-fort as MCP tools, for the agents that don't run on Hermes (whose agora_vault plugin
 * offers the same): a Claude Code session (code-sessions.ts) and the bots on Claude Code or Codex
 * (engine-tools.ts). A login's password only once its person agreed on the card posted in the
 * conversation, a missing login typed by them on a card and kept in their vault, a payment card's
 * number never.
 */

export const VAULT_SEARCH = "vault_search";
export const VAULT_LOGIN = "vault_use_login";
export const VAULT_ASK = "vault_ask_login";
export const VAULT_TOOL_NAMES = [VAULT_SEARCH, VAULT_LOGIN, VAULT_ASK];
/** How often a login request is read again while its card waits for an answer. */
const POLL_MS = 1_500;

export const VAULT_TOOLS = [
  {
    name: VAULT_SEARCH,
    description:
      "Cherche dans le coffre-fort de la personne (identifiants, cartes de paiement, coordonnées) par titre, site ou champ. Rend les champs visibles de chaque élément (identifiant, nom, e-mail, adresse…), jamais un mot de passe ni un numéro de carte.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Le texte cherché : un nom de site, un titre, un e-mail. Vide : tout." },
        kind: { type: "string", enum: ["login", "card", "contact"], description: "Seulement ce type d'élément." },
      },
      additionalProperties: false,
    },
  },
  {
    name: VAULT_LOGIN,
    description:
      "Demande le mot de passe d'un identifiant du coffre-fort. La personne reçoit une carte dans la conversation avec ta raison et doit l'autoriser : l'outil attend sa réponse (5 minutes au plus) et rend l'identifiant et le mot de passe si elle accepte.",
    inputSchema: {
      type: "object",
      properties: {
        item_id: { type: "string", description: "L'id de l'identifiant, rendu par vault_search." },
        reason: { type: "string", description: "Pourquoi tu en as besoin, en une phrase que la personne lit sur la carte." },
      },
      required: ["item_id", "reason"],
      additionalProperties: false,
    },
  },
  {
    name: VAULT_ASK,
    description:
      "Tu dois te connecter à un site et vault_search ne trouve aucun identifiant pour lui (inutile d'attendre sa page de connexion) : la personne reçoit une carte dans la conversation avec ta raison, y saisit son identifiant et son mot de passe, qui sont enregistrés dans son coffre-fort. L'outil attend sa réponse (5 minutes au plus) et les rend.",
    inputSchema: {
      type: "object",
      properties: {
        website: { type: "string", description: "L'adresse du site, par exemple https://www.exemple.fr (sa page de connexion convient)." },
        reason: { type: "string", description: "Ce que tu vas y faire, en une phrase que la personne lit sur la carte." },
      },
      required: ["website", "reason"],
      additionalProperties: false,
    },
  },
];

/** What the agent is told, its tools named as its engine sees them (`mcp__agora__vault_search`…). */
export const vaultNote = (tool: (name: string) => string, onBehalf?: string) =>
  [
    `Tu peux lire le coffre-fort de la personne qui ${onBehalf ? `t'a confié cette session, pour le compte de ${onBehalf}` : "te parle"} : cherche un identifiant ou des coordonnées avec ${tool(VAULT_SEARCH)}.`,
    `Le mot de passe d'un identifiant passe toujours par ${tool(VAULT_LOGIN)}, avec la raison : la personne reçoit une carte dans la conversation et doit l'autoriser, l'outil attend sa réponse.`,
    `On te demande de te connecter à un site, ou un site le demande, et aucun identifiant n'existe pour lui : ${tool(VAULT_ASK)} tout de suite, avec l'adresse du site et la raison, sans attendre que sa page de connexion s'affiche ni conclure que tu ne peux pas.`,
    `La personne le saisit sur une carte dans la conversation, il est enregistré dans son coffre-fort et l'outil te le rend. Ne lui demande jamais un mot de passe dans la conversation.`,
    "Ne recopie jamais un mot de passe dans un fichier, un commit, un log ou ta réponse : saisis-le là où il sert, puis oublie-le. Le numéro et le code d'une carte de paiement ne te sont jamais donnés.",
  ].join(" ");

/**
 * Runs one vault tool for `turn`. A login request waits on its card until answered, expired, or
 * `alive()` turns false (the agent's run ended); `waiting` is told when it starts and stops waiting.
 */
export async function vaultToolCall(
  turn: VaultTurn,
  name: string,
  args: Record<string, unknown>,
  opts: { alive?: () => boolean; waiting?: (requestId: string, on: boolean) => void } = {},
): Promise<string> {
  const alive = opts.alive ?? (() => true);
  try {
    if (name === VAULT_SEARCH) {
      const kind = typeof args.kind === "string" && ["login", "card", "contact"].includes(args.kind) ? (args.kind as "login" | "card" | "contact") : undefined;
      const items = await botSearch(turn, typeof args.query === "string" ? args.query.slice(0, 200) : undefined, kind);
      return items.length ? JSON.stringify(items, null, 2) : "Aucun élément ne correspond.";
    }
    if (name !== VAULT_LOGIN && name !== VAULT_ASK) throw new Error(`Unknown tool: ${name}`);
    const reason = typeof args.reason === "string" ? args.reason.trim().slice(0, 500) : "";
    let request: { id: string };
    if (name === VAULT_ASK) {
      const website = typeof args.website === "string" ? args.website.trim().slice(0, 500) : "";
      if (!website || !reason) throw new Error("website et reason sont requis.");
      request = await askLogin(turn, website, reason);
    } else {
      const itemId = typeof args.item_id === "string" ? args.item_id.trim().slice(0, 100) : "";
      if (!itemId || !reason) throw new Error("item_id et reason sont requis.");
      request = await requestLogin(turn, itemId, reason);
    }
    opts.waiting?.(request.id, true);
    try {
      const until = Date.now() + REQUEST_TTL_MS;
      while (Date.now() < until && alive()) {
        const answer = await botRequestStatus(turn, request.id);
        if (answer.status === "approved" && "password" in answer) {
          return [
            "La personne a autorisé l'accès. Saisis-le là où il sert, sans jamais le recopier ailleurs.",
            answer.website && `Site : ${answer.website}`,
            `Identifiant : ${answer.username}`,
            `Mot de passe : ${answer.password}`,
          ]
            .filter(Boolean)
            .join("\n");
        }
        if (answer.status === "denied")
          return name === VAULT_ASK
            ? "La personne a refusé la carte (bouton Refuser) : elle ne veut pas donner d'identifiant pour ce site. Ne le redemande pas, ne lui propose pas de le saisir et ne liste pas d'autres pistes : dis-lui en une phrase que tu ne te connectes pas sans, puis arrête-toi."
            : "La personne a refusé l'accès à cet identifiant (bouton Refuser). Ne le redemande pas et ne liste pas d'autres pistes : dis-lui en une phrase que tu ne te connectes pas sans, puis arrête-toi.";
        if (answer.status !== "pending") break;
        await Bun.sleep(POLL_MS);
      }
      return "La carte a expiré sans réponse (5 minutes). Dis-le en une phrase : la personne peut te le redemander quand elle est là.";
    } finally {
      opts.waiting?.(request.id, false);
    }
  } catch (err) {
    if (err instanceof VaultError) throw new Error(err.message);
    throw err;
  }
}
