import { useQuery } from "@tanstack/react-query";
import { toolLabel, type CodeSession, type CodeStep } from "@agora/core";
import { codeSessions } from "@agora/core/i18n";
import { AgentAvatar } from "@/components/AgentAvatar";
import { STATE_TONE } from "@/components/CodeSessionMarks";
import { ModelLogo } from "@/components/ProviderLogo";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { defineMessages, useT } from "@/i18n";
import { conversationsQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** What a tool does, as a verb in the present: « Lit.. project-tour.tsx ». */
const messages = defineMessages({
  en: {
    verbs: {
      Read: "Reading",
      Edit: "Editing",
      MultiEdit: "Editing",
      Write: "Writing",
      NotebookEdit: "Editing",
      Bash: "Running",
      BashOutput: "Reading",
      Grep: "Searching",
      Glob: "Listing",
      WebFetch: "Reading",
      WebSearch: "Searching",
      Task: "Delegating",
      Agent: "Delegating",
      TodoWrite: "Planning",
      Skill: "Using",
    } as Record<string, string>,
    working: "Working",
  },
  fr: {
    verbs: {
      Read: "Lit",
      Edit: "Modifie",
      MultiEdit: "Modifie",
      Write: "Écrit",
      NotebookEdit: "Modifie",
      Bash: "Exécute",
      BashOutput: "Lit",
      Grep: "Cherche",
      Glob: "Liste",
      WebFetch: "Lit",
      WebSearch: "Cherche",
      Task: "Délègue",
      Agent: "Délègue",
      TodoWrite: "Planifie",
      Skill: "Utilise",
    } as Record<string, string>,
    working: "Travaille",
  },
});

type ToolStep = Extract<CodeStep, { kind: "tool" }>;

/** A path reads as its file name; the folders it sits in on the server say nothing. */
const shortTitle = (title: string) => title.replace(/\S*\/([^\s/]+)/g, "$1");

/** The action under way: the latest running one, a subagent's own before the call that started it. */
function currentTool(steps: CodeStep[]): ToolStep | undefined {
  const running = steps.filter((s): s is ToolStep => s.kind === "tool" && s.status === "running");
  return running.findLast((s) => s.name !== "Agent" && s.name !== "Task") ?? running.at(-1);
}

/**
 * Figma « V3 · Sessions de code », the composer's top line: who works (the bot's orb, else the engine's
 * logo), then what it does now, its verb in the running colour and its target after it. Nothing while it rests.
 */
export function SessionLiveLine({ session, steps }: { session: CodeSession; steps: CodeStep[] }) {
  const t = useT(messages);
  const tc = useT(codeSessions);
  const { data: conversations = [] } = useQuery(conversationsQuery);
  if (session.status !== "running") return null;
  const agent = session.agentId ? conversations.find((c) => c.id === session.conversationId)?.agents.find((a) => a.id === session.agentId) : undefined;
  const tool = currentTool(steps);
  const label = tool ? toolLabel(tool.name, tc.toolNames) : null;
  const verb = tool ? (t.verbs[tool.name] ?? label!.name) : null;
  const target = tool ? (tool.title && tool.title !== tool.name ? shortTitle(tool.title) : (label!.action ?? "")) : null;
  return (
    <div className="flex min-w-0 items-center gap-2.5 text-sm">
      {agent ? <AgentAvatar agent={agent} className="size-5 shrink-0" /> : <ModelLogo provider={session.engine} className="size-4 shrink-0" />}
      {verb ? (
        <span className="flex min-w-0 items-center gap-1">
          <span className={cn("shrink-0", STATE_TONE.running)}>{verb}..</span>
          {target && <span className="min-w-0 truncate text-muted-foreground">{target}</span>}
        </span>
      ) : (
        <Shimmer as="span" className="min-w-0 truncate">
          {session.activity || t.working}
        </Shimmer>
      )}
    </div>
  );
}
