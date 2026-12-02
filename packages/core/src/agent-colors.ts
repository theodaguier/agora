/**
 * Figma « Agora · Agents »: the 8 bot colours, each with its clay mascot. A bot's colour is its
 * accent in a conversation (your bubbles, send, primary buttons): « Agora · Accent du bot ».
 * Stored colours are snapped to the palette (older agents were saved with other hex values).
 */
export const AGENT_COLORS = ["#9a6a4b", "#1fa855", "#f26b1d", "#2f7cf6", "#14a89a", "#9a7cf0", "#9ca3af", "#e5484d"] as const;

/**
 * What an orb says about its agent (Figma « Agora v3 · orbes Master et proactifs », B): the master,
 * the default agent, and the proactive ones, which an enabled webhook wakes on its own.
 */
export type AgentMark = "master" | "proactive";

/** The master's orb turns through the bot palette, clockwise from the top. */
export const MASTER_ORB_COLORS = ["#2f7cf6", "#14a89a", "#1fa855", "#f26b1d", "#e5484d", "#9a7cf0", "#2f7cf6"] as const;

/** `a` moved towards `b` by `k` (0 to 1), two "#rrggbb" colours: the master's palette in between its stops. */
export function mixColors(a: string, b: string, k: number) {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  const mix = (x: number, y: number) => Math.round(x + (y - x) * k);
  return `rgb(${mix(r1!, r2!)},${mix(g1!, g2!)},${mix(b1!, b2!)})`;
}

/** The proactive badge (a lightning bolt on a disc): its size and its offset from the orb's top left, in orb widths. */
export const PROACTIVE_BADGE = { size: 11 / 18, offset: 11 / 18, glyph: 7 / 11 } as const;

/** The mascot of each palette colour, in the same order (file names of the mascot images). */
export const AGENT_MASCOTS = ["brown", "green", "orange", "blue", "teal", "violet", "grey", "red"] as const;
export type AgentMascot = (typeof AGENT_MASCOTS)[number];

const rgb = (hex: string) => {
  const n = Number.parseInt(hex.replace("#", "").slice(0, 6), 16);
  return Number.isNaN(n) ? [0, 0, 0] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Index in AGENT_COLORS of the palette colour closest to `color`. */
export function agentColorIndex(color: string) {
  const [r, g, b] = rgb(color);
  let best = 0;
  let bestDistance = Infinity;
  AGENT_COLORS.forEach((c, i) => {
    const [r2, g2, b2] = rgb(c);
    const d = (r! - r2!) ** 2 + (g! - g2!) ** 2 + (b! - b2!) ** 2;
    if (d < bestDistance) [best, bestDistance] = [i, d];
  });
  return best;
}

/** The bot's accent: its colour, snapped to the palette. */
export const agentAccentColor = (color: string) => AGENT_COLORS[agentColorIndex(color)]!;

/**
 * The colour a new bot starts with: the palette colour the fewest bots already have (in palette order on
 * a tie), so two bots don't share a mascot while another one is free.
 */
export function leastUsedAgentColor(used: string[]) {
  const counts = AGENT_COLORS.map(() => 0);
  for (const c of used) counts[agentColorIndex(c)]!++;
  return AGENT_COLORS[counts.indexOf(Math.min(...counts))]!;
}

/** The mascot of a bot's colour. */
export const agentMascot = (color: string): AgentMascot => AGENT_MASCOTS[agentColorIndex(color)]!;
