import { describe, expect, test } from "bun:test";
import { internalAgoraMcp } from "./engine-tools";
import { parseReply } from "./onboarding";

describe("internalAgoraMcp", () => {
  const rpc = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) };

  test("refuses a call without a live run's token", async () => {
    expect((await internalAgoraMcp.request("/", rpc)).status).toBe(403);
    expect((await internalAgoraMcp.request("/", { ...rpc, headers: { ...rpc.headers, authorization: "Bearer nope" } })).status).toBe(403);
  });
});

describe("parseReply: browser block", () => {
  test("reads a handoff and takes it out of the text", () => {
    const parsed = parseReply('Connecte-toi dans la fenêtre.\n\n```browser\n{"handoff": "Connecte-toi à Instagram"}\n```');
    expect(parsed.browserHandoff).toBe("Connecte-toi à Instagram");
    expect(parsed.text).toBe("Connecte-toi dans la fenêtre.");
  });

  test("leaves a malformed block in the text", () => {
    const parsed = parseReply('Voilà.\n```browser\n{"handoff": ""}\n```');
    expect(parsed.browserHandoff).toBeUndefined();
    expect(parsed.text).toContain("```browser");
  });
});
