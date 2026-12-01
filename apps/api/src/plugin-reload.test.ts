import { describe, expect, test } from "bun:test";
import { reloadPluginsIfMissing } from "./hermes-admin";

/** Injected gateway answer and restart counter: no mock.module (global to the whole run). */
function gateway(answer: string[] | Error) {
  const calls = { listed: [] as string[], restarts: 0 };
  const deps = {
    listed: async (profile: string) => {
      calls.listed.push(profile);
      if (answer instanceof Error) throw answer;
      return answer;
    },
    restart: () => void calls.restarts++,
  };
  return { calls, deps };
}

describe("reloadPluginsIfMissing", () => {
  test("restarts the gateway when it serves the profile without the plugin's toolset", async () => {
    // A bot created after the gateway started: its config lists agora_code, the gateway never loaded it.
    const { calls, deps } = gateway(["web", "file", "terminal"]);
    expect(await reloadPluginsIfMissing("bot-adba3199", "agora_code", deps)).toBe(true);
    expect(calls.listed).toEqual(["bot-adba3199"]);
    expect(calls.restarts).toBe(1);
  });

  test("leaves the gateway alone when the toolset is loaded, enabled or not", async () => {
    const { calls, deps } = gateway(["web", "agora_code"]);
    expect(await reloadPluginsIfMissing("bot-a", "agora_code", deps)).toBe(false);
    expect(calls.restarts).toBe(0);
  });

  test("leaves the gateway alone when it does not answer for the profile", async () => {
    // Down, or not serving the new profile yet: it loads every linked plugin when it does.
    const { calls, deps } = gateway(new Error("Hermes /v1/toolsets 404"));
    expect(await reloadPluginsIfMissing("bot-new", "agora_code", deps)).toBe(false);
    expect(calls.restarts).toBe(0);
  });
});
