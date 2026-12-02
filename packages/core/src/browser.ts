/**
 * The agents' web browser (apps/api browser-exit.ts): where its traffic leaves for the internet.
 * Straight from the server by default; through one of the SSH machines (Settings › Machines) when sites
 * refuse the server's address (a datacenter IP Instagram answers 429 to). Chosen in Settings › Browser.
 */

export type BrowserSettings = {
  /** The SSH machine the browsers go out through (an `ssh -D` tunnel); null: straight from the server. */
  exitHostId: string | null;
};

/** Where the tunnel stands: `direct` without a machine, `idle` until a browser first needs it. */
export type BrowserExitStatus = { state: "direct" } | { state: "idle" } | { state: "open" } | { state: "error"; error: string };

export type BrowserSettingsDto = BrowserSettings & { status: BrowserExitStatus };

/** The test of the way out: the public address sites see. */
export type BrowserExitTest = { ok: true; ip: string; via: "server" | "machine" } | { ok: false; error: string };
