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
import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { FlashIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

const FILL = { width: "100%", height: "100%" } as const;
const WEDGES = masterWedges();
const pct = (n: number) => `${n * 100}%`;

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

  const look = useRef<SVGGElement>(null);
  const onPointerMove = (e: PointerEvent<HTMLSpanElement>) => {
    if (!lively || e.pointerType !== "mouse" || !look.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
    const y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
    look.current.style.setProperty("--gx", `${(x * 6).toFixed(2)}px`);
    look.current.style.setProperty("--gy", `${(y * 5).toFixed(2)}px`);
  };
  const onPointerLeave = () => {
    look.current?.style.setProperty("--gx", "0px");
    look.current?.style.setProperty("--gy", "0px");
  };

  const rhythm = agentRhythm(rhythmKey);
  const working = shown === "focused" || shown === "thinking";
  const parts = AGENT_FACES[shown];
  const style = { "--blink-dur": `${(5.4 + rhythm * 3.2).toFixed(2)}s`, "--blink-delay": `${(-rhythm * 6).toFixed(2)}s` } as CSSProperties;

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
      style={style}
    >
      <svg viewBox="0 0 32 32" className="block overflow-visible" style={FILL}>
        <defs>
          <radialGradient id={`${id}b`} cx="0.4" cy="0.38" r="0.66">
            <stop offset="0" stopColor={shade(base, 255, 0.22)} />
            <stop offset="0.6" stopColor={base} />
            <stop offset="1" stopColor={shade(base, 0, 0.3)} />
          </radialGradient>
          <radialGradient id={`${id}l`} cx="0.4" cy="0.38" r="0.66">
            <stop offset="0" stopColor="#fff" stopOpacity="0.3" />
            <stop offset="0.6" stopColor="#fff" stopOpacity="0" />
            <stop offset="1" stopColor="#000" stopOpacity="0.3" />
          </radialGradient>
          <linearGradient id={`${id}r`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
            <stop offset="1" stopColor={shade(master ? "#9a7cf0" : base, 255, 0.55)} stopOpacity="0.5" />
          </linearGradient>
          <radialGradient id={`${id}h`}>
            <stop offset="0" stopColor="#fff" stopOpacity="0.75" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <clipPath id={`${id}c`}>
            <path d={spec.d} />
          </clipPath>
          <filter id={`${id}s`} x="-50%" y="-50%" width="200%" height="200%">
            <feDropShadow dx="0" dy="3" stdDeviation="2.4" floodColor={shade(master ? "#9a7cf0" : base, 0, 0.45)} floodOpacity="0.45" />
          </filter>
          <filter id={`${id}g`} x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="2.6" />
          </filter>
          <filter id={`${id}f`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="0.45" />
          </filter>
        </defs>
        {/* The figure moves as one: idle motion of its shape, the breath while it works. */}
        <g className={cn("orb-figure", lively && `orb-idle-${shape}`, lively && working && "orb-breath")}>
          {working && <path d={spec.d} fill={master ? "#9a7cf0" : base} filter={`url(#${id}g)`} className="orb-halo" />}
          <g filter={`url(#${id}s)`}>
            {master ? (
              <g clipPath={`url(#${id}c)`}>
                <g className={cn(lively && "orb-spin")}>
                  {WEDGES.map((w, i) => (
                    <path key={i} d={w.d} fill={w.color} />
                  ))}
                </g>
                <path d={spec.d} fill={`url(#${id}l)`} />
              </g>
            ) : (
              <path d={spec.d} fill={`url(#${id}b)`} />
            )}
          </g>
          <path d={spec.d} fill={`url(#${id}r)`} />
          <g transform={`translate(${face.x.toFixed(3)} ${face.y.toFixed(3)}) scale(${face.k.toFixed(4)})`}>
            <g ref={look} className="orb-look">
              <g className={cn("orb-face", swapping && "orb-swap")}>
                <g className={cn("orb-read", shown === "focused" && "is-reading")}>
                  <g className={cn("orb-eyes", rhythm > 0.5 && "is-double")}>
                    <FaceParts parts={parts} role="eyes" />
                  </g>
                </g>
                <FaceParts parts={parts} role="rest" />
              </g>
            </g>
          </g>
          <ellipse
            cx={spec.highlight.cx}
            cy={spec.highlight.cy}
            rx={spec.highlight.rx}
            ry={spec.highlight.ry}
            transform={`rotate(${spec.highlight.rotate} ${spec.highlight.cx} ${spec.highlight.cy})`}
            fill={`url(#${id}h)`}
            filter={`url(#${id}f)`}
          />
        </g>
      </svg>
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
