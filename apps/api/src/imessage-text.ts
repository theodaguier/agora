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

/** Images told apart by their first bytes. */
const SIGNATURES: { mime: string; ext: string; test: (b: Uint8Array) => boolean }[] = [
  { mime: "image/jpeg", ext: "jpg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/png", ext: "png", test: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { mime: "image/gif", ext: "gif", test: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 },
  { mime: "image/webp", ext: "webp", test: (b) => String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP" },
];

/**
 * The type a received file really has. The bridge converts iPhone photos to JPEG but still calls
 * them « image/heic », « IMG_1234.heic »: taken at its word, neither the bot nor a browser shows it.
 * Anything not recognized keeps what the bridge said.
 */
export function actualType(head: Uint8Array, name: string, mime: string) {
  const found = SIGNATURES.find((s) => s.test(head));
  if (!found || found.mime === mime) return { name, mime };
  const base = name.replace(/\.[^./]*$/, "");
  return { name: `${base || "image"}.${found.ext}`, mime: found.mime };
}
