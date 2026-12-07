import {
  AGENT_FACES,
  AGENT_SHAPES,
  agentAccentColor,
  agentRhythm,
  agentShape,
  FACE_BLUSH,
  FACE_INK,
  faceTransform,
  masterWedges,
  PROACTIVE_BADGE,
  shade,
  type AgentMark,
  type AgentMood,
  type FacePart,
} from "@agora/core";
import { useEffect, useId, useRef, useState, type PointerEvent, type RefObject } from "react";
import { FlashIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

const WEDGES = masterWedges();
const pct = (n: number) => `${n * 100}%`;
/** One layer of the figure: an SVG over the whole box (its own style, so `[&_svg]:size-4` can't shrink it). */
const LAYER = "pointer-events-none absolute inset-0 block overflow-visible";
const FILL = { width: "100%", height: "100%" } as const;

/** The shape as a mask, for the master's turning colours (a layer of their own, see below). */
const maskOf = (d: string) => {
  const url = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><path d='${d}'/></svg>`)}")`;
  return { maskImage: url, WebkitMaskImage: url, maskSize: "100% 100%", WebkitMaskSize: "100% 100%", maskRepeat: "no-repeat", WebkitMaskRepeat: "no-repeat" };
};

/** Where the eyes are, down the face's 96 box (they shut towards that line). */
const eyeLine = (parts: FacePart[]) => {
  const eyes = parts.filter((p) => p.kind === "ellipse" && p.role === "eye");
  return eyes.length ? eyes.reduce((sum, p) => sum + (p.kind === "ellipse" ? p.cy : 0), 0) / eyes.length : 40;
};

// A blink: the eyes shut and open again. Some agents blink twice.
const SHUT = { transform: "scaleY(0.08)", easing: "ease" };
const OPEN = { transform: "scaleY(1)", easing: "ease" };
const BLINK: Keyframe[] = [OPEN, { ...SHUT, offset: 0.4 }, OPEN];
const DOUBLE_BLINK: Keyframe[] = [OPEN, { ...SHUT, offset: 0.182 }, { ...OPEN, offset: 0.394 }, { ...OPEN, offset: 0.606 }, { ...SHUT, offset: 0.788 }, OPEN];

/**
 * The eyes blink every 5 to 9 s, each agent on its own rhythm: one short animation per blink, of the
 * eyes' own layer (see AgentOrb).
 */
function useBlink(eyes: RefObject<SVGSVGElement | null>, rhythm: number) {
  useEffect(() => {
    const period = (5.4 + rhythm * 3.2) * 1000;
    const double = rhythm > 0.5;
    // Agents on screen together don't blink together.
    const first = ((((double ? 0.8 : 0.9) * period - rhythm * 6000) % period) + period) % period;
    let timer: ReturnType<typeof setTimeout>;
    const blink = () => {
      if (!document.hidden) eyes.current?.animate(double ? DOUBLE_BLINK : BLINK, { duration: period * (double ? 0.066 : 0.03) });
      timer = setTimeout(blink, period);
    };
    timer = setTimeout(blink, first);
    return () => clearTimeout(timer);
  }, [eyes, rhythm]);
}

/** A face's marks: the eyes (and their lights) blink and look around; the mouth and cheeks stay put. */
function FaceParts({ parts, role }: { parts: FacePart[]; role: "eyes" | "rest" }) {
  const mine = parts.filter((p) => (role === "eyes" ? p.role === "eye" || p.role === "light" : p.role === "mouth" || p.role === "blush"));
  return (
    <>
      {mine.map((p, i) =>
        p.kind === "ellipse" ? (
          <ellipse
            key={i}
            cx={p.cx}
            cy={p.cy}
            rx={p.rx}
            ry={p.ry}
            fill={p.role === "light" ? "#fff" : p.role === "blush" ? FACE_BLUSH : FACE_INK}
            opacity={p.role === "light" ? 0.9 : p.role === "blush" ? 0.45 : 0.92}
          />
        ) : p.fill ? (
          <path key={i} d={p.d} fill={FACE_INK} opacity={0.92} />
        ) : (
          <path key={i} d={p.d} fill="none" stroke={FACE_INK} strokeWidth={p.width ?? 2.6} strokeLinecap="round" strokeLinejoin="round" />
        ),
      )}
    </>
  );
}

/**
 * A bot's figure (Figma « Agora v3 » sections « formes », « expressions », « rendu et animations »):
 * its shape in its palette colour, lit from the top left with a highlight, a light along the bottom
 * edge and a soft coloured shadow; its face says what it is doing.
 * - `mark`: the master turns through every bot colour; a proactive one carries a lightning bolt.
 * - `mood`: the face; it changes during a blink. Working moods light a halo behind the figure.
 * - `lively` (large figures: profile, settings): idle motion of its shape, the master's colours turn,
 *   the eyes follow the pointer, a press squeezes it and a click gets a wink. Lists stay calm.
 * Drawn inside a sized box, so containers that size their icons (`[&_svg]:size-4`) can't shrink it.
 *
 * Whatever moves is a layer of its own (an element: the halo, the master's colours, the eyes, the
 * whole figure), never a part inside an SVG: WebKit (Safari, the desktop app) animates a whole element
 * on the GPU, but a part of an SVG by restyling and laying out the whole page at every frame, which
 * with a list of agents on screen kept a core busy and made the app stutter.
 */
export function AgentOrb({
  color,
  shape: rawShape,
  mark,
  mood = "neutral",
  lively,
  rhythmKey,
  className,
}: {
  color: string;
  shape?: string;
  mark?: AgentMark;
  mood?: AgentMood;
  lively?: boolean;
  /** The agent's id: each agent blinks on its own rhythm. */
  rhythmKey?: string;
  className?: string;
}) {
  const id = useId().replace(/[^\w-]/g, "");
  const shape = agentShape(rawShape);
  const spec = AGENT_SHAPES[shape];
  const base = agentAccentColor(color);
  const master = mark === "master";
  const glow = master ? "#9a7cf0" : base;
  const face = faceTransform(shape);

  // A click on a lively figure: a wink, for a moment.
  const [wink, setWink] = useState(false);
  const target = wink ? "wink" : mood;
  // The face changes while the eyes are shut: swap at the middle of a short blink.
  const [shown, setShown] = useState<AgentMood>(target);
  const [swapping, setSwapping] = useState(false);
  useEffect(() => {
    if (target === shown) return;
    setSwapping(true);
    const swap = setTimeout(() => setShown(target), 70);
    const open = setTimeout(() => setSwapping(false), 190);
    return () => {
      clearTimeout(swap);
      clearTimeout(open);
    };
  }, [target, shown]);
  // Woken: the badge pops and a wave leaves the figure, once.
  const [waking, setWaking] = useState(false);
  useEffect(() => {
    if (mood !== "surprised") return;
    setWaking(true);
    const t = setTimeout(() => setWaking(false), 900);
    return () => clearTimeout(t);
  }, [mood]);

  // The gaze, read by the face's layers (`.orb-look`).
  const onPointerMove = (e: PointerEvent<HTMLSpanElement>) => {
    if (!lively || e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
    const y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
    e.currentTarget.style.setProperty("--gx", `${(x * 6).toFixed(2)}px`);
    e.currentTarget.style.setProperty("--gy", `${(y * 5).toFixed(2)}px`);
  };
  const onPointerLeave = (e: PointerEvent<HTMLSpanElement>) => {
    e.currentTarget.style.setProperty("--gx", "0px");
    e.currentTarget.style.setProperty("--gy", "0px");
  };

  const rhythm = agentRhythm(rhythmKey);
  const eyes = useRef<SVGSVGElement>(null);
  useBlink(eyes, rhythm);
  const working = shown === "focused" || shown === "thinking";
  const parts = AGENT_FACES[shown];
  const faceGroup = `translate(${face.x.toFixed(3)} ${face.y.toFixed(3)}) scale(${face.k.toFixed(4)})`;
  // The face's 96 box within the figure's 32 one: where the eyes' layer sits.
  const faceBox = { left: pct(face.x / 32), top: pct(face.y / 32), width: pct((96 * face.k) / 32), height: pct((96 * face.k) / 32) };

  return (
    <span
      aria-hidden
      data-lively={lively || undefined}
      onPointerMove={lively ? onPointerMove : undefined}
      onPointerLeave={lively ? onPointerLeave : undefined}
      onClick={
        lively
          ? () => {
              setWink(true);
              setTimeout(() => setWink(false), 900);
            }
          : undefined
      }
      className={cn("agent-orb relative inline-block shrink-0", className ?? "size-10")}
    >
      {/* The figure moves as one: idle motion of its shape, the breath while it works. */}
      <span className={cn("orb-figure absolute inset-0", lively && `orb-idle-${shape}`, lively && working && "orb-breath")}>
        {working && (
          <svg viewBox="0 0 32 32" className={cn(LAYER, "orb-halo")} style={FILL}>
            <defs>
              <filter id={`${id}g`} x="-60%" y="-60%" width="220%" height="220%">
                <feGaussianBlur stdDeviation="2.6" />
              </filter>
            </defs>
            <path d={spec.d} fill={glow} filter={`url(#${id}g)`} />
          </svg>
        )}
        <svg viewBox="0 0 32 32" className={LAYER} style={FILL}>
          <defs>
            <radialGradient id={`${id}b`} cx="0.4" cy="0.38" r="0.66">
              <stop offset="0" stopColor={shade(base, 255, 0.22)} />
              <stop offset="0.6" stopColor={base} />
              <stop offset="1" stopColor={shade(base, 0, 0.3)} />
            </radialGradient>
            <filter id={`${id}s`} x="-50%" y="-50%" width="200%" height="200%">
              <feDropShadow dx="0" dy="3" stdDeviation="2.4" floodColor={shade(glow, 0, 0.45)} floodOpacity="0.45" />
            </filter>
          </defs>
          <path d={spec.d} fill={master ? glow : `url(#${id}b)`} filter={`url(#${id}s)`} />
        </svg>
        {master && (
          <span className="pointer-events-none absolute inset-0" style={maskOf(spec.d)}>
            <svg viewBox="0 0 32 32" className={cn(LAYER, lively && "orb-spin")} style={FILL}>
              {WEDGES.map((w, i) => (
                <path key={i} d={w.d} fill={w.color} />
              ))}
            </svg>
          </span>
        )}
        <svg viewBox="0 0 32 32" className={LAYER} style={FILL}>
          <defs>
            <radialGradient id={`${id}l`} cx="0.4" cy="0.38" r="0.66">
              <stop offset="0" stopColor="#fff" stopOpacity="0.3" />
              <stop offset="0.6" stopColor="#fff" stopOpacity="0" />
              <stop offset="1" stopColor="#000" stopOpacity="0.3" />
            </radialGradient>
            <linearGradient id={`${id}r`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
              <stop offset="1" stopColor={shade(glow, 255, 0.55)} stopOpacity="0.5" />
            </linearGradient>
          </defs>
          {master && <path d={spec.d} fill={`url(#${id}l)`} />}
          <path d={spec.d} fill={`url(#${id}r)`} />
          <g transform={faceGroup}>
            <g className="orb-look">
              <g className={cn("orb-face", swapping && "orb-swap")}>
                <FaceParts parts={parts} role="rest" />
              </g>
            </g>
          </g>
        </svg>
        <span className={cn("pointer-events-none absolute", shown === "focused" && "orb-read")} style={faceBox}>
          <svg
            ref={eyes}
            viewBox="0 0 96 96"
            className="block overflow-visible"
            style={{ ...FILL, transformOrigin: `50% ${pct(eyeLine(parts) / 96)}` }}
          >
            <g className="orb-look">
              <g className={cn("orb-face", swapping && "orb-swap")}>
                <FaceParts parts={parts} role="eyes" />
              </g>
            </g>
          </svg>
        </span>
        <svg viewBox="0 0 32 32" className={LAYER} style={FILL}>
          <defs>
            <radialGradient id={`${id}h`}>
              <stop offset="0" stopColor="#fff" stopOpacity="0.75" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </radialGradient>
            <filter id={`${id}f`} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="0.45" />
            </filter>
          </defs>
          <ellipse
            cx={spec.highlight.cx}
            cy={spec.highlight.cy}
            rx={spec.highlight.rx}
            ry={spec.highlight.ry}
            transform={`rotate(${spec.highlight.rotate} ${spec.highlight.cx} ${spec.highlight.cy})`}
            fill={`url(#${id}h)`}
            filter={`url(#${id}f)`}
          />
        </svg>
      </span>
      {mark === "proactive" && (
        <>
          {waking && <span className="orb-wave pointer-events-none absolute inset-0 rounded-full border-2" style={{ borderColor: base }} />}
          <span
            className={cn("absolute flex items-center justify-center rounded-full bg-background text-foreground", waking && "orb-pop")}
            style={{ left: pct(PROACTIVE_BADGE.offset), top: pct(PROACTIVE_BADGE.offset), width: pct(PROACTIVE_BADGE.size), height: pct(PROACTIVE_BADGE.size) }}
          >
            <FlashIcon fill="currentColor" stroke="none" style={{ width: pct(PROACTIVE_BADGE.glyph), height: pct(PROACTIVE_BADGE.glyph) }} />
          </span>
        </>
      )}
    </span>
  );
}
