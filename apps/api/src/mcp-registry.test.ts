import { afterAll, expect, test } from "bun:test";
import { needsOwnOAuthClient } from "@agora/core";
import { remoteNeedsOAuth } from "./mcp-registry";

// An MCP server asking for OAuth (401 + WWW-Authenticate), one open to anyone, one that fails.
const server = Bun.serve({
  port: 0,
  fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/oauth") return new Response("", { status: 401, headers: { "WWW-Authenticate": 'Bearer resource_metadata="https://x/.well-known/oauth-protected-resource"' } });
    if (path === "/open") return Response.json({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18", capabilities: {} } });
    return new Response("", { status: 500 });
  },
});
afterAll(() => server.stop(true));

test("a remote server answering 401 signs in through OAuth", async () => {
  expect(await remoteNeedsOAuth(`http://localhost:${server.port}/oauth`)).toBe(true);
  expect(await remoteNeedsOAuth(`http://localhost:${server.port}/open`)).toBe(false);
  expect(await remoteNeedsOAuth(`http://localhost:${server.port}/broken`)).toBe(false);
  expect(await remoteNeedsOAuth("http://localhost:1/unreachable")).toBe(false);
});

test("a provider refusing dynamic registration calls for the admin's own client", () => {
  // Dropbox, as Hermes reports it (2026-12-02).
  expect(
    needsOwnOAuthClient(
      "'dropbox' only allows pre-approved OAuth clients — it rejected client registration (403), so no browser flow can start.",
    ),
  ).toBe(true);
  expect(needsOwnOAuthClient("Server does not support dynamic client registration")).toBe(true);
  expect(needsOwnOAuthClient("Authorization denied.")).toBe(false);
  expect(needsOwnOAuthClient(null)).toBe(false);
});
