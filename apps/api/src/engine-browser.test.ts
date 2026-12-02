import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserPrompt, browserToolName, engineBrowser, internalBrowser } from "./engine-browser";
import { env } from "./env";

// env is parsed once for the whole run: point it at a scratch instance, never the real one.
const home = mkdtempSync(join(tmpdir(), "agora-engine-browser-"));
const realHome = env.HERMES_HOME;
env.HERMES_HOME = home;
afterAll(() => {
  env.HERMES_HOME = realHome;
});

const profile = (name: string, config: string) => {
  mkdirSync(join(home, "profiles", name), { recursive: true });
  writeFileSync(join(home, "profiles", name, "config.yaml"), config);
};

describe("browserToolName", () => {
  test("names the engines' browser tools as Hermes names its own", () => {
    expect(browserToolName("mcp__browser__browser_navigate")).toBe("browser_navigate");
    expect(browserToolName("browser.browser_click")).toBe("browser_click");
    expect(browserToolName("browser_type")).toBe("browser_type");
  });

  test("leaves the other tools alone", () => {
    expect(browserToolName("mcp__gsc-remote__list_sites")).toBe("mcp__gsc-remote__list_sites");
    expect(browserToolName("mcp__browser__other")).toBe("mcp__browser__other");
    expect(browserToolName("WebSearch")).toBe("WebSearch");
  });
});

describe("engineBrowser", () => {
  test("none for a profile that denies the browser toolset", async () => {
    profile("closed", "agent:\n  disabled_toolsets:\n    - browser\n");
    const browser = await engineBrowser("closed", "conv-1");
    expect(browser.server).toBeNull();
  });

  test("Playwright MCP over the run's own discovery address, until disposed", async () => {
    profile("open", "agent:\n  disabled_toolsets: []\n");
    const browser = await engineBrowser("open", "conv-1");
    const args = browser.server!.args;
    const endpoint = args[args.indexOf("--cdp-endpoint") + 1]!;
    expect(endpoint).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${env.PORT}/api/internal/browser/[0-9a-f]{64}$`));
    const token = endpoint.split("/").at(-1)!;
    // Through the proxy: refused, even with a live token.
    const proxied = await internalBrowser.request(`/${token}/json/version/`, { headers: { "x-forwarded-for": "1.2.3.4" } });
    expect(proxied.status).toBe(403);
    browser.dispose();
    expect((await internalBrowser.request(`/${token}/json/version/`)).status).toBe(403);
  });

  test("an unknown token is refused", async () => {
    expect((await internalBrowser.request("/nope/json/version")).status).toBe(403);
  });
});

describe("browserPrompt", () => {
  test("names the engine's tools and gives the screen's address", () => {
    expect(browserPrompt("claude-code", "c1")).toContain("`mcp__browser__*`");
    expect(browserPrompt("codex", "c1")).toContain("`browser` MCP server");
    expect(browserPrompt("claude-code", "c1")).toContain(`${env.WEB_ORIGIN}/c/c1/screen`);
    expect(browserPrompt("hermes", "c1")).toContain("```browser");
  });
});
