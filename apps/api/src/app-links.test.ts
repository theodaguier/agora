import { describe, expect, test } from "bun:test";
import { APP_LINK_TTL_MS, SIGN_IN_LINK_TTL_MS, appLinkToken, readAppLinkToken, signAppLinks } from "./app-links";
import { parseReply } from "./onboarding";

const now = Date.UTC(2026, 11, 3, 9);

describe("app link tokens", () => {
  test("a token gives back who it is for and where it goes, until it expires", () => {
    const token = appLinkToken("user-1", "/c/abc-123/screen", now);
    expect(readAppLinkToken(token, now + 1000)).toEqual({ userId: "user-1", path: "/c/abc-123/screen", expiresAt: now + APP_LINK_TTL_MS });
    expect(readAppLinkToken(token, now + APP_LINK_TTL_MS + 1000)).toBeNull();
  });

  test("a changed payload or signature is refused", () => {
    const [payload, signature] = appLinkToken("user-1", "/c/abc", now).split(".");
    const other = Buffer.from(JSON.stringify({ u: "admin", p: "/c/abc", e: now / 1000 + 3600 })).toString("base64url");
    expect(readAppLinkToken(`${other}.${signature}`, now)).toBeNull();
    expect(readAppLinkToken(`${payload}.${signature!.slice(1)}x`, now)).toBeNull();
    expect(readAppLinkToken(`${payload}`, now)).toBeNull();
    expect(readAppLinkToken(`${payload}.${signature}.x`, now)).toBeNull();
  });

  test("a sign-in link leads home and lasts 15 minutes", () => {
    const token = appLinkToken("user-1", "/", now, SIGN_IN_LINK_TTL_MS);
    expect(readAppLinkToken(token, now + 14 * 60_000)?.path).toBe("/");
    expect(readAppLinkToken(token, now + 16 * 60_000)).toBeNull();
  });

  test("only home, a conversation or its screen: no other page, no other site", () => {
    expect(() => appLinkToken("user-1", "https://evil.example", now)).toThrow();
    expect(() => appLinkToken("user-1", "/settings", now)).toThrow();
    expect(() => appLinkToken("user-1", "/c/abc/../../x", now)).toThrow();
  });
});

describe("signAppLinks", () => {
  const sign = (path: string) => `https://app.test/o/<${path}>`;

  test("links to this conversation and its screen are signed, others left alone", () => {
    const text = "Regarde https://app.test/c/abc/screen, ou [ici](https://app.test/c/abc). Pas https://app.test/c/other ni https://app.test/c/abc/files.";
    expect(signAppLinks(text, "abc", sign, "https://app.test/")).toBe(
      "Regarde https://app.test/o/</c/abc/screen>, ou [ici](https://app.test/o/</c/abc>). Pas https://app.test/c/other ni https://app.test/c/abc/files.",
    );
  });

  test("a longer id sharing the start is not this conversation", () => {
    expect(signAppLinks("https://app.test/c/abc-2", "abc", sign, "https://app.test")).toBe("https://app.test/c/abc-2");
  });
});

describe("parseReply: sign-in block", () => {
  test("asks for the link and leaves no trace in the text", () => {
    const parsed = parseReply("Je t'envoie ton lien.\n\n```sign-in\n{}\n```");
    expect(parsed.signIn).toBe(true);
    expect(parsed.text).toBe("Je t'envoie ton lien.");
  });

  test("a reply without it asks for nothing", () => {
    expect(parseReply("Bonjour").signIn).toBe(false);
  });
});
