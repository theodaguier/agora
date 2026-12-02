import { MASTER_ORB_COLORS, mixColors } from "./agent-colors";

/*
 * An agent's body and face (Figma « Agora v3 » sections « formes des agents » and « expressions des
 * agents »). Plain data, drawn by the web (SVG) and the app (react-native-svg) alike.
 */

export type AgentShape = "bean" | "pill" | "triangle" | "shield" | "circle" | "cloud" | "drop";

/**
 * What the face shows, from what the agent is doing:
 * - neutral: available;
 * - focused: writing its reply;
 * - thinking: running a tool, nothing written yet;
 * - happy: it just finished;
 * - surprised: a trigger (webhook, code session) just woke it;
 * - worried: its turn failed, or it waits for an approval;
 * - sleepy: nothing from it for a long while;
 * - wink: a click on its large orb.
 */
export type AgentMood = "neutral" | "focused" | "thinking" | "happy" | "surprised" | "worried" | "sleepy" | "wink";

type ShapeSpec = {
  /** Outline in a 32 × 32 box. */
  d: string;
  /** Where the face sits (centre, in the 32 box) and how large it is (1 = the circle's). */
  face: { x: number; y: number; scale: number };
  /** The specular highlight: an ellipse in the 32 box, rotated by `rotate` degrees. */
  highlight: { cx: number; cy: number; rx: number; ry: number; rotate: number };
};

export const AGENT_SHAPES: Record<AgentShape, ShapeSpec> = {
  bean: { d: "M16 6c7.5 0 13 4.6 13 10.6S23.5 27 16 27 3 22.6 3 16.6 8.5 6 16 6Z", face: { x: 16, y: 16.8, scale: 1 }, highlight: { cx: 11.5, cy: 11, rx: 4, ry: 2.5, rotate: -14 } },
  pill: { d: "M11 9h10a8 8 0 0 1 0 16H11a8 8 0 0 1 0-16Z", face: { x: 16, y: 17.2, scale: 0.92 }, highlight: { cx: 10, cy: 12.3, rx: 3.5, ry: 1.7, rotate: -8 } },
  triangle: { d: "M14.3 5.1a2 2 0 0 1 3.4 0l11 19A2 2 0 0 1 27 27H5a2 2 0 0 1-1.7-2.9l11-19Z", face: { x: 16, y: 19.6, scale: 0.78 }, highlight: { cx: 14.8, cy: 9.9, rx: 2.2, ry: 1.5, rotate: -55 } },
  shield: { d: "M14.9 3.6a2 2 0 0 1 2.2 0l9 5.7a2 2 0 0 1 .9 1.7v9.6a2 2 0 0 1-.9 1.7l-9 5.7a2 2 0 0 1-2.2 0l-9-5.7a2 2 0 0 1-.9-1.7V11a2 2 0 0 1 .9-1.7l9-5.7Z", face: { x: 16, y: 16.2, scale: 0.88 }, highlight: { cx: 11.4, cy: 9.4, rx: 3, ry: 1.8, rotate: -30 } },
  circle: { d: "M16 4a12 12 0 1 1 0 24 12 12 0 0 1 0-24Z", face: { x: 16, y: 16, scale: 1 }, highlight: { cx: 11.9, cy: 9.8, rx: 3.5, ry: 2.2, rotate: -18 } },
  cloud: { d: "M10 26a7 7 0 0 1-1.2-13.9A8 8 0 0 1 24 10.3 7.5 7.5 0 0 1 23 26H10Z", face: { x: 17, y: 18.8, scale: 0.86 }, highlight: { cx: 14, cy: 8.6, rx: 3.5, ry: 1.8, rotate: -12 } },
  drop: { d: "M16 3.5s10 10.4 10 16.5a10 10 0 0 1-20 0C6 13.9 16 3.5 16 3.5Z", face: { x: 16, y: 20, scale: 0.86 }, highlight: { cx: 12.7, cy: 14, rx: 2.5, ry: 1.8, rotate: -40 } },
};

export const agentShape = (shape: string | undefined): AgentShape => (shape && shape in AGENT_SHAPES ? (shape as AgentShape) : "circle");

/** The face's transform from its 96 × 96 drawing box into the shape's 32 box. */
export function faceTransform(shape: AgentShape) {
  const { x, y, scale } = AGENT_SHAPES[shape].face;
  const k = (scale * 32) / 96;
  return { k, x: x - 48 * k, y: y - 46 * k };
}

/** One mark of a face, in its 96 × 96 box. `role` groups them: eyes blink and look around, the rest stays. */
export type FacePart =
  | { kind: "ellipse"; role: "eye" | "light" | "mouth" | "blush"; cx: number; cy: number; rx: number; ry: number }
  | { kind: "path"; role: "eye" | "mouth"; d: string; fill?: boolean; width?: number };

export const FACE_INK = "#121216";
export const FACE_BLUSH = "#ff7a9a";

const eye = (cx: number, cy: number, rx = 4.8, ry = 7.7): FacePart[] => [
  { kind: "ellipse", role: "eye", cx, cy, rx, ry },
  { kind: "ellipse", role: "light", cx: cx + rx * 0.45, cy: cy - ry * 0.55, rx: 1.7, ry: 1.7 },
];
const arc = (cx: number, cy: number): FacePart => ({ kind: "path", role: "eye", d: `M${cx - 5} ${cy + 2}Q${cx} ${cy - 6} ${cx + 5} ${cy + 2}`, width: 3.2 });
const lid = (x0: number, y0: number, x1: number, y1: number, ry = 7.7): FacePart => ({ kind: "path", role: "eye", d: `M${x0} ${y0}L${x1} ${y1}L${x1} 40A4.8 ${ry} 0 0 1 ${x0} 40Z`, fill: true });
const mouth = (d: string, width = 2.6): FacePart => ({ kind: "path", role: "mouth", d, width });
const blush: FacePart[] = [
  { kind: "ellipse", role: "blush", cx: 27, cy: 51, rx: 5.5, ry: 3.2 },
  { kind: "ellipse", role: "blush", cx: 69, cy: 51, rx: 5.5, ry: 3.2 },
];
const smile = mouth("M42 54.5Q48 60.5 54 54.5");

export const AGENT_FACES: Record<AgentMood, FacePart[]> = {
  neutral: [...eye(36.5, 40), ...eye(59.5, 40)],
  focused: [lid(31.7, 35.6, 41.3, 37.6), lid(54.7, 37.6, 64.3, 35.6), mouth("M44.5 57L51.5 57", 2.4)],
  thinking: [...eye(40, 37, 4.8, 5.6), ...eye(62.5, 36.5), mouth("M45 57.5L52.5 56", 2.4)],
  happy: [arc(36.5, 41), arc(59.5, 41), smile, ...blush],
  surprised: [...eye(36.5, 39, 6, 8.6), ...eye(59.5, 39, 6, 8.6), { kind: "ellipse", role: "mouth", cx: 48, cy: 58.5, rx: 3, ry: 3.6 }],
  worried: [lid(31.7, 38.6, 41.3, 35), lid(54.7, 35, 64.3, 38.6), mouth("M43 58.5Q48 54.5 53 58.5", 2.4)],
  sleepy: [
    { kind: "path", role: "eye", d: "M31.7 41L41.3 41A4.8 5.4 0 0 1 31.7 41Z", fill: true },
    { kind: "path", role: "eye", d: "M54.7 41L64.3 41A4.8 5.4 0 0 1 54.7 41Z", fill: true },
  ],
  wink: [arc(36.5, 41), ...eye(59.5, 40), smile],
};

/** How long a passing mood shows before the face goes back to what the agent is doing (ms). */
export const MOOD_MS: Partial<Record<AgentMood, number>> = { happy: 2500, surprised: 1400, worried: 8000, wink: 900 };

/** No word from the agent for this long: it dozes (ms). */
export const SLEEPY_AFTER_MS = 14 * 24 * 3600_000;

/**
 * The master's colours, as thin wedges clockwise from the top around the 32 box (SVG has no conic
 * gradient). They overflow the box so any shape clipped out of it is covered.
 */
export function masterWedges(count = 72) {
  const out: { d: string; color: string }[] = [];
  const r = 24;
  const point = (a: number) => `${(16 + r * Math.sin(a)).toFixed(2)} ${(16 - r * Math.cos(a)).toFixed(2)}`;
  for (let i = 0; i < count; i++) {
    const at = (i / count) * (MASTER_ORB_COLORS.length - 1);
    const from = Math.floor(at);
    const color = mixColors(MASTER_ORB_COLORS[from]!, MASTER_ORB_COLORS[Math.min(from + 1, MASTER_ORB_COLORS.length - 1)]!, at - from);
    // A hair wider than its share, so no seam shows between two wedges.
    const a0 = (i / count) * 2 * Math.PI - 0.01;
    const a1 = ((i + 1) / count) * 2 * Math.PI + 0.01;
    out.push({ color, d: `M16 16L${point(a0)}A${r} ${r} 0 0 1 ${point(a1)}Z` });
  }
  return out;
}

/** A stable number in [0, 1) from an id: each agent blinks on its own rhythm. */
export function agentRhythm(id: string | undefined) {
  if (!id) return 0.37;
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return (h % 1000) / 1000;
}
