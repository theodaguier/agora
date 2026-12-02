import { toolLabel, type CodeSession, type CodeStep } from "@agora/core";
import { codeSessions } from "@agora/core/i18n";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { defineMessages, useT } from "@/i18n";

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
 * What the session does right now, one quiet line over the composer: the whole action, verb and
 * target (« Exécute npm test », « Lit project-tour.tsx »), shimmering while it runs. No band, no logo,
 * no colour: the stop button already says it is at work. Nothing while it rests.
 */
export function SessionLiveLine({ session, steps }: { session: CodeSession; steps: CodeStep[] }) {
  const t = useT(messages);
  const tc = useT(codeSessions);
  if (session.status !== "running") return null;
  const tool = currentTool(steps);
  const label = tool ? toolLabel(tool.name, tc.toolNames) : null;
  const verb = tool ? (t.verbs[tool.name] ?? label!.name) : null;
  const target = tool ? (tool.title && tool.title !== tool.name ? shortTitle(tool.title) : (label!.action ?? "")) : null;
  const text = verb ? [verb, target].filter(Boolean).join(" ") : session.activity || t.working;
  return (
    <Shimmer as="p" className="min-w-0 truncate px-1 text-sm">
      {text}
    </Shimmer>
  );
}
