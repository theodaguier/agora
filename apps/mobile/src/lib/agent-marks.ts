import { SLEEPY_AFTER_MS, type AgentMark, type AgentMood } from "@agora/core";
import { useQuery } from "@tanstack/react-query";
import { presenceQuery } from "./presence";
import { agentMarksQuery, agentsQuery, conversationsQuery } from "./queries";
import { useAgentActivity } from "./realtime";

/* apps/web/src/lib/agent-marks.ts */

/** The mark an agent's orb carries: master (the default agent), proactive (woken by a webhook), or none. */
export function useAgentMark(agentId: string | undefined): AgentMark | undefined {
  const { data } = useQuery({ ...agentMarksQuery, enabled: !!agentId });
  if (!agentId || !data) return undefined;
  return data.master === agentId ? "master" : data.proactive.includes(agentId) ? "proactive" : undefined;
}

/** What an agent's face shows: what it does now, focused while it works elsewhere, else neutral or sleepy. */
export function useAgentMood(agentId: string | undefined): AgentMood {
  const activity = useAgentActivity(agentId);
  const idle = !!agentId && !activity;
  const { data: elsewhere } = useQuery({ ...presenceQuery, enabled: idle, select: (s) => s.workingAgents.includes(agentId!) });
  const { data: lastMessage } = useQuery({ ...agentsQuery, enabled: idle, select: (list) => list.find((a) => a.id === agentId)?.lastMessageAt ?? null });
  const { data: lastConversation } = useQuery({
    ...conversationsQuery,
    enabled: idle,
    select: (list) => list.reduce<string | null>((max, c) => (c.agents.some((a) => a.id === agentId) && (!max || c.lastAt > max) ? c.lastAt : max), null),
  });
  if (activity) return activity;
  if (elsewhere) return "focused";
  const last = [lastMessage, lastConversation].filter((x): x is string => !!x).sort().pop();
  return last && Date.now() - new Date(last).getTime() > SLEEPY_AFTER_MS ? "sleepy" : "neutral";
}
