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
import { useEffect, useId, useState } from "react";
import { View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from "react-native-reanimated";
import Svg, { ClipPath, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Stop } from "react-native-svg";
import { FlashIcon } from "@/components/icons";

/*
 * apps/web/src/components/AgentOrb.tsx: the same figure (shape, material, face, marks). The body is
 * one static SVG; the halo and the eyes are SVGs in animated views, so blinking and breathing run on
 * the UI thread with plain view transforms. No pointer here: no gaze, no press, no idle motion.
 */

const WEDGES = masterWedges();
const OUT = Easing.bezier(0.23, 1, 0.32, 1);
const SINE = Easing.bezier(0.37, 0, 0.63, 1);

function Parts({ parts, role }: { parts: FacePart[]; role: "eyes" | "rest" }) {
  const mine = parts.filter((p) => (role === "eyes" ? p.role === "eye" || p.role === "light" : p.role === "mouth" || p.role === "blush"));
  return (
    <>
      {mine.map((p, i) =>
        p.kind === "ellipse" ? (
          <Ellipse
            key={i}
            cx={p.cx}
            cy={p.cy}
            rx={p.rx}
            ry={p.ry}
            fill={p.role === "light" ? "#fff" : p.role === "blush" ? FACE_BLUSH : FACE_INK}
            opacity={p.role === "light" ? 0.9 : p.role === "blush" ? 0.45 : 0.92}
          />
        ) : p.fill ? (
          <Path key={i} d={p.d} fill={FACE_INK} opacity={0.92} />
        ) : (
          <Path key={i} d={p.d} fill="none" stroke={FACE_INK} strokeWidth={p.width ?? 2.6} strokeLinecap="round" strokeLinejoin="round" />
        ),
      )}
    </>
  );
}

export function AgentOrb({
  color,
  shape: rawShape,
  mark,
  mood = "neutral",
  rhythmKey,
  size,
}: {
  color: string;
  shape?: string;
  mark?: AgentMark;
  mood?: AgentMood;
  rhythmKey?: string;
  size: number;
}) {
  const id = useId().replace(/[^\w-]/g, "");
  const shape = agentShape(rawShape);
  const spec = AGENT_SHAPES[shape];
  const base = agentAccentColor(color);
  const master = mark === "master";
  const tint = master ? "#9a7cf0" : base;
  const face = faceTransform(shape);
  const reduce = useReducedMotion();

  // The face changes during a short blink.
  const [shown, setShown] = useState<AgentMood>(mood);
  const swap = useSharedValue(1);
  useEffect(() => {
    if (mood === shown) return;
    swap.value = withSequence(withTiming(0.08, { duration: 70, easing: OUT }), withTiming(1, { duration: 120, easing: OUT }));
    const t = setTimeout(() => setShown(mood), 70);
    return () => clearTimeout(t);
  }, [mood, shown, swap]);
  const lid = useSharedValue(1);
  // Blinks on the agent's own rhythm.
  const rhythm = agentRhythm(rhythmKey);
  useEffect(() => {
    const every = 5400 + rhythm * 3200;
    const blink = () => withSequence(withTiming(0.08, { duration: 70, easing: OUT }), withTiming(1, { duration: 110, easing: OUT }));
    lid.value = withDelay(
      rhythm * 4000,
      withRepeat(rhythm > 0.5 ? withSequence(withDelay(every, blink()), withDelay(120, blink())) : withSequence(withDelay(every, blink())), -1),
    );
  }, [rhythm, lid]);
  const eyes = useAnimatedStyle(() => ({ transform: [{ scaleY: lid.value * swap.value }] }));

  // Working: the halo behind the figure lights up and fades, on a 2.4 s breath.
  const working = shown === "focused" || shown === "thinking";
  const glow = useSharedValue(0);
  useEffect(() => {
    glow.value = working ? withRepeat(withTiming(1, { duration: 1200, easing: SINE }), -1, true) : withTiming(0, { duration: 300 });
  }, [working, glow]);
  const halo = useAnimatedStyle(() => ({
    opacity: working ? 0.15 + glow.value * 0.55 : 0,
    transform: [{ scale: reduce ? 1.2 : 1.05 + glow.value * 0.3 }],
  }));

  // Woken: the bolt pops.
  const pop = useSharedValue(1);
  useEffect(() => {
    if (mood !== "surprised" || mark !== "proactive" || reduce) return;
    pop.value = withSequence(withTiming(1.25, { duration: 220, easing: OUT }), withTiming(0.97, { duration: 200, easing: OUT }), withTiming(1, { duration: 180, easing: OUT }));
  }, [mood, mark, reduce, pop]);
  const badgeStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));

  const parts = AGENT_FACES[shown];
  const faceBox = { transform: `translate(${face.x} ${face.y}) scale(${face.k})` };
  const badge = size * PROACTIVE_BADGE.size;
  // The eyes' layer turns around the face's middle: where the face sits in the 32 box.
  const eyeOrigin = { top: (face.y + 40 * face.k) / 32 - 0.5, left: (face.x + 48 * face.k) / 32 - 0.5 };

  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View pointerEvents="none" style={[{ position: "absolute", width: size, height: size }, halo]}>
        <Svg width={size} height={size} viewBox="0 0 32 32">
          <Path d={spec.d} fill={tint} opacity={0.55} />
        </Svg>
      </Animated.View>
      <Svg width={size} height={size} viewBox="0 0 32 32">
        <Defs>
          <RadialGradient id={`${id}b`} cx="0.4" cy="0.38" r="0.66">
            <Stop offset="0" stopColor={shade(base, 255, 0.22)} />
            <Stop offset="0.6" stopColor={base} />
            <Stop offset="1" stopColor={shade(base, 0, 0.3)} />
          </RadialGradient>
          <RadialGradient id={`${id}l`} cx="0.4" cy="0.38" r="0.66">
            <Stop offset="0" stopColor="#ffffff" stopOpacity={0.3} />
            <Stop offset="0.6" stopColor="#ffffff" stopOpacity={0} />
            <Stop offset="1" stopColor="#000000" stopOpacity={0.3} />
          </RadialGradient>
          <LinearGradient id={`${id}r`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0.55" stopColor="#ffffff" stopOpacity={0} />
            <Stop offset="1" stopColor={shade(tint, 255, 0.55)} stopOpacity={0.5} />
          </LinearGradient>
          <RadialGradient id={`${id}h`} cx="0.5" cy="0.5" r="0.5">
            <Stop offset="0" stopColor="#ffffff" stopOpacity={0.75} />
            <Stop offset="1" stopColor="#ffffff" stopOpacity={0} />
          </RadialGradient>
          <ClipPath id={`${id}c`}>
            <Path d={spec.d} />
          </ClipPath>
        </Defs>
        {master ? (
          <G clipPath={`url(#${id}c)`}>
            {WEDGES.map((w, i) => (
              <Path key={i} d={w.d} fill={w.color} />
            ))}
            <Path d={spec.d} fill={`url(#${id}l)`} />
          </G>
        ) : (
          <Path d={spec.d} fill={`url(#${id}b)`} />
        )}
        <Path d={spec.d} fill={`url(#${id}r)`} />
        <G {...faceBox}>
          <Parts parts={parts} role="rest" />
        </G>
        <Ellipse
          cx={spec.highlight.cx}
          cy={spec.highlight.cy}
          rx={spec.highlight.rx}
          ry={spec.highlight.ry}
          rotation={spec.highlight.rotate}
          origin={`${spec.highlight.cx}, ${spec.highlight.cy}`}
          fill={`url(#${id}h)`}
        />
      </Svg>
      <Animated.View
        pointerEvents="none"
        style={[{ position: "absolute", width: size, height: size, transformOrigin: `${(eyeOrigin.left + 0.5) * 100}% ${(eyeOrigin.top + 0.5) * 100}%` }, eyes]}
      >
        <Svg width={size} height={size} viewBox="0 0 32 32">
          <G {...faceBox}>
            <Parts parts={parts} role="eyes" />
          </G>
        </Svg>
      </Animated.View>
      {mark === "proactive" && (
        <Animated.View
          className="absolute items-center justify-center rounded-full bg-background"
          style={[{ left: size * PROACTIVE_BADGE.offset, top: size * PROACTIVE_BADGE.offset, width: badge, height: badge }, badgeStyle]}
        >
          <FlashIcon size={badge * PROACTIVE_BADGE.glyph} strokeWidth={2.5} className="text-foreground" />
        </Animated.View>
      )}
    </View>
  );
}
