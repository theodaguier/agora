import { expect, test } from "bun:test";
import { builtinOAuthClient, oauthRelay, RELAY_CALLBACK, unwrapState, viaRelay, wrapState } from "./oauth-relay";

const authorizeUrl = (redirect: string, state = "hermes-state") =>
  `https://www.dropbox.com/oauth2/authorize?client_id=app&response_type=code&redirect_uri=${encodeURIComponent(redirect)}&state=${state}&code_challenge=x`;

test("the state carries the instance's callback and the provider's state", () => {
  const wrapped = wrapState("https://agora.example.com/", "dropbox", "abc");
  expect(unwrapState(wrapped)).toEqual({ o: "https://agora.example.com", n: "dropbox", s: "abc" });
  expect(unwrapState("abc")).toBeNull();
});

test("the relay only sends back to an instance origin", () => {
  expect(unwrapState(wrapState("http://evil.example.com", "dropbox", "s"))).toBeNull();
  expect(unwrapState(wrapState("https://agora.example.com/phish", "dropbox", "s"))).toBeNull();
  expect(unwrapState(wrapState("javascript:alert(1)", "dropbox", "s"))).toBeNull();
  expect(unwrapState(wrapState("https://agora.example.com", "../admin", "s"))).toBeNull();
  expect(unwrapState(wrapState("http://localhost:5173", "dropbox", "s"))?.o).toBe("http://localhost:5173");
});

test("only authorizations through the relay get a wrapped state", () => {
  const relayed = new URL(viaRelay(authorizeUrl(RELAY_CALLBACK), "dropbox", "https://agora.example.com"));
  expect(unwrapState(relayed.searchParams.get("state"))).toEqual({ o: "https://agora.example.com", n: "dropbox", s: "hermes-state" });
  expect(relayed.searchParams.get("redirect_uri")).toBe(RELAY_CALLBACK);
  const direct = authorizeUrl("https://agora.example.com/api/mcp-oauth/callback/pennylane");
  expect(viaRelay(direct, "pennylane", "https://agora.example.com")).toBe(direct);
});

test("a built-in client's extra parameters ride on the relayed authorization", () => {
  const dropbox = builtinOAuthClient("https://mcp.dropbox.com/mcp")!;
  expect(dropbox.client_id).toBeTruthy();
  const relayed = new URL(viaRelay(authorizeUrl(RELAY_CALLBACK), "dropbox", "https://agora.example.com", dropbox));
  expect(relayed.searchParams.get("token_access_type")).toBe("offline");
});

test("the relay redirects the provider's answer to the instance, original state restored", async () => {
  const state = wrapState("https://agora.example.com", "dropbox", "hermes-state");
  const res = await oauthRelay.request(`/callback?code=c0de&state=${state}`);
  expect(res.status).toBe(302);
  const to = new URL(res.headers.get("location")!);
  expect(to.origin + to.pathname).toBe("https://agora.example.com/api/mcp-oauth/callback/dropbox");
  expect(to.searchParams.get("code")).toBe("c0de");
  expect(to.searchParams.get("state")).toBe("hermes-state");
  const denied = await oauthRelay.request(`/callback?error=access_denied&state=${state}`);
  expect(new URL(denied.headers.get("location")!).searchParams.get("error")).toBe("access_denied");
  expect((await oauthRelay.request(`/callback?state=${state}`)).status).toBe(400);
  expect((await oauthRelay.request("/callback?code=c&state=plain")).status).toBe(400);
});

test("a built-in client is picked by the MCP server's host", () => {
  const clients = { "mcp.dropbox.com": { client_id: "agora-app" } };
  expect(builtinOAuthClient("https://mcp.dropbox.com/mcp", clients)?.client_id).toBe("agora-app");
  expect(builtinOAuthClient("https://mcp.pennylane.com/mcp", clients)).toBeUndefined();
  expect(builtinOAuthClient(null, clients)).toBeUndefined();
});
