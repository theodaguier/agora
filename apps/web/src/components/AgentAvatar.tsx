import { AgentOrb } from "@/components/AgentOrb";
import { useAgentMark, useAgentMood } from "@/lib/agent-marks";

/**
 * Figma « Avatar agent »: the bot's figure in its shape and colour, marked when it is the master or
 * proactive, its face showing what it does. `lively`: a large figure (profile, settings) that moves
 * on its own and answers the pointer.
 */
export function AgentAvatar({ agent, className, lively }: { agent: { id?: string; avatar: { color: string; shape?: string } }; className?: string; lively?: boolean }) {
  const mark = useAgentMark(agent.id);
  const mood = useAgentMood(agent.id);
  return <AgentOrb color={agent.avatar.color} shape={agent.avatar.shape} mark={mark} mood={mood} lively={lively} rhythmKey={agent.id} className={className ?? "size-10"} />;
}
