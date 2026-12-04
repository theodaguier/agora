export type Role = "admin" | "member";

export interface Bot {
  id: string;
  name: string;
  /** Name of the Hermes profile that powers this bot. */
  hermesProfile: string;
}

export interface Conversation {
  id: string;
  title: string;
  botId: string;
  pinned: boolean;
  updatedAt: string;
}

export * from "./soul";
export * from "./events";
export * from "./handles";
export * from "./availability";
export * from "./integrations";
export * from "./mcp-env";
export * from "./messages";
export * from "./timeline";
export * from "./code-sessions";
export * from "./rank";
export * from "./server";
export * from "./previews";
export * from "./artifact-kit";
export * from "./media";
export * from "./video";
export * from "./devices";
export * from "./model-names";
export * from "./agent-colors";
export * from "./agent-face";
export * from "./attachments";
export * from "./vaults";
export * from "./ssh";
export * from "./browser";
export * from "./person-avatar";
export * from "./projects";
export * from "./ui-mode";
export * from "./home";
