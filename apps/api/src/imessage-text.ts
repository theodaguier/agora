/**
 * What iMessage can show of a bot's reply (imessage.ts): plain text. Markdown marks go, links keep
 * their address, list bullets become « • ». Anything the app draws (choices, cards, files, sessions)
 * can't travel: a link to the conversation says there is more there.
 */

/** Past this, a reply is cut and the rest is read in the app. */
export const MAX_IMESSAGE_TEXT = 4000;

/** Markdown to the plain text a phone shows as is. */
export function plainText(markdown: string) {
  return (
    markdown
      .replace(/\r\n/g, "\n")
      // Code blocks: their content, without the fences.
      .replace(/^```[^\n]*\n([\s\S]*?)^```[ \t]*(?:\n|$)/gm, "$1")
      // Images: their description only.
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      // [text](url): the address stays readable and tappable.
      .replace(/\[([^\]]+)\]\((\S+?)\)/g, (_, text: string, url: string) => (text === url ? url : `${text} (${url})`))
      .replace(/^#{1,6}[ \t]+/gm, "")
      .replace(/^[ \t]*>[ \t]?/gm, "")
      .replace(/^[ \t]*([-*_])([ \t]*\1){2,}[ \t]*$/gm, "")
      .replace(/^([ \t]*)[-*+][ \t]+/gm, "$1• ")
      .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
      .replace(/(?<![\w*])\*(?=\S)([^*\n]*?\S)\*(?!\w)/g, "$1")
      .replace(/(?<![\w_])_(?=\S)([^_\n]*?\S)_(?![\w])/g, "$1")
      .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "$1")
      .replace(/`([^`\n]+)`/g, "$1")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

/** Message data the app shows and a text can't carry. */
const APP_ONLY = ["choices", "questions", "views", "previews", "attachments", "codeSessions", "mcpRequest", "skillRequest", "botRequest", "tasks", "routines", "approvals"];

/** The reply as sent over iMessage, or null when there's nothing to send. */
export function imessageReply(text: string, data: Record<string, unknown> | null | undefined, link: string, more: string) {
  let body = plainText(text);
  const cut = body.length > MAX_IMESSAGE_TEXT;
  if (cut) body = `${body.slice(0, MAX_IMESSAGE_TEXT).trimEnd()}…`;
  const appOnly = cut || APP_ONLY.some((key) => {
    const value = data?.[key];
    return Array.isArray(value) ? value.length > 0 : value != null;
  });
  if (!appOnly) return body || null;
  return [body, `${more} ${link}`].filter(Boolean).join("\n\n");
}

/** An address as the bridge gives it: a phone number in international form, an email in lowercase. */
export function normalizeHandle(address: string) {
  const trimmed = address.trim();
  if (trimmed.includes("@")) return trimmed.toLowerCase();
  const digits = trimmed.replace(/[^\d+]/g, "");
  return digits.startsWith("00") ? `+${digits.slice(2)}` : digits;
}

/** Characters of a link code: no 0/O or 1/I to mistype. 32 of them, so a random byte maps evenly. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;

export const newLinkCode = () => [...crypto.getRandomValues(new Uint8Array(CODE_LENGTH))].map((b) => CODE_ALPHABET[b & 31]).join("");

/** The code a message is, if it is one: spaces, dashes and case don't matter. */
export function readLinkCode(text: string) {
  const compact = text.replace(/[\s-]/g, "").toUpperCase();
  return compact.length === CODE_LENGTH && [...compact].every((c) => CODE_ALPHABET.includes(c)) ? compact : null;
}
