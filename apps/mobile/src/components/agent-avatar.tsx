import { View } from "react-native";
import { AgentOrb } from "@/components/agent-orb";
import { useResolveClassNames } from "uniwind";
import { useAgentMark, useAgentMood } from "@/lib/agent-marks";
import { cn } from "@/lib/utils";

/* apps/web/src/components/AgentAvatar.tsx, Figma « Avatar agent » */

/** Width of a `size-*` class, for components drawn at a given pixel size (SVG, masks); `size` props win over it. */
export function useSize(className: string | undefined, fallback: number) {
  const style = useResolveClassNames(className ?? "") as { width?: number };
  return typeof style.width === "number" ? style.width : fallback;
}

/** The bot's figure in its shape and colour, marked when it is the master or proactive, its face showing what it does. */
export function AgentAvatar({ agent, className, size: px }: { agent: { id?: string; avatar: { color: string; shape?: string } }; className?: string; size?: number }) {
  const mark = useAgentMark(agent.id);
  const mood = useAgentMood(agent.id);
  const resolved = useSize(className, 40);
  const size = px ?? resolved;
  return (
    <View className={cn("shrink-0", className)} style={{ width: size, height: size }}>
      <AgentOrb color={agent.avatar.color} shape={agent.avatar.shape} mark={mark} mood={mood} rhythmKey={agent.id} size={size} />
    </View>
  );
}
