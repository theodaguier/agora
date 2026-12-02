import { useState, type ReactNode } from "react";
import {
  codeSessionState,
  codeToolInput,
  codeWorkCounts,
  codeWorkKind,
  codeWorkSummary,
  figmaUploadCount,
  toolLabel,
  type CodeSession,
  type CodeStep,
} from "@agora/core";
import { codeSessions } from "@agora/core/i18n";
import { BrandLogo } from "@/components/BrandLogo";
import { CodeStateIcon, STATE_TONE } from "@/components/CodeSessionMarks";
import { Shimmer } from "@/components/ai-elements/shimmer";
import {
  CheckCircleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseCircleIcon,
  FileCodeIcon,
  FileImageIcon,
  GlobeIcon,
  LoaderIcon,
  PaletteIcon,
  PlugIcon,
  PullRequestIcon,
  TerminalIcon,
} from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { defineMessages, useT } from "@/i18n";
import { clockTime, dividerLabel } from "@/lib/dates";
import { cn } from "@/lib/utils";

/**
 * Figma « Agora v3 · suivre le travail d'un agent » (788:445): a session told as phases. Each sentence
 * of the agent opens a phase; the actions after it are summed up in one line under it (« 6 lectures,
 * 4 commandes »), unfolding to one plain-language row per action; the phase under way says the action
 * it is doing now instead. Once it is over, a result card closes the stream.
 */

const messages = defineMessages({
  en: {
    /** What a tool does, as a verb: the action under way (« Reading project-tour.tsx »). */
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
    read: (file: string) => `Reads ${file}`,
    readMany: (n: number) => `Reads ${n} files`,
    search: "Searches the code",
    list: "Lists files",
    output: "Reads a command's output",
    fetch: (domain: string) => `Reads ${domain}`,
    webSearch: (query: string) => `Searches the web for “${query}”`,
    command: "Runs a command",
    run: (command: string) => `Runs ${command}`,
    edit: (file: string) => `Edits ${file}`,
    write: (file: string) => `Writes ${file}`,
    figmaEdit: "Edits the Figma file",
    figmaUpload: (n: number) => (n === 1 ? "Sends an image to Figma" : `Sends ${n} images to Figma`),
    figmaCapture: "Looks at the result in Figma",
    figmaRead: "Reads the Figma file",
    use: (server: string) => `Uses ${server}`,
    more: (n: number) => `+ ${n}`,
    done: "Done",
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
    read: (file: string) => `Lit ${file}`,
    readMany: (n: number) => `Lit ${n} fichiers`,
    search: "Cherche dans le code",
    list: "Liste des fichiers",
    output: "Lit la sortie d'une commande",
    fetch: (domain: string) => `Consulte ${domain}`,
    webSearch: (query: string) => `Cherche « ${query} » sur le web`,
    command: "Exécute une commande",
    run: (command: string) => `Exécute ${command}`,
    edit: (file: string) => `Modifie ${file}`,
    write: (file: string) => `Écrit ${file}`,
    figmaEdit: "Modifie le fichier Figma",
    figmaUpload: (n: number) => (n <= 1 ? "Envoie une image dans Figma" : `Envoie ${n} images dans Figma`),
    figmaCapture: "Regarde le rendu dans Figma",
    figmaRead: "Lit le fichier Figma",
    use: (server: string) => `Utilise ${server}`,
    more: (n: number) => `+ ${n}`,
    done: "Terminée",
  },
});

type Messages = (typeof messages)["en"];

export type ToolStep = Extract<CodeStep, { kind: "tool" }>;
type TextStep = Extract<CodeStep, { kind: "text" }>;
type OtherStep = Exclude<CodeStep, ToolStep | TextStep>;

const parentOf = (s: CodeStep) => ("parentId" in s ? s.parentId : undefined);
const isSubagent = (s: CodeStep) => s.kind === "tool" && (s.name === "Agent" || s.name === "Task");

/** A path reads as its file name; the folders it sits in on the server say nothing. */
const fileName = (path: string) => path.split("/").pop() || path;

/** A URL as its site: « are.na ». */
const domainOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
};

/** A command's own line, from its call's input (« $ npm test »). */
const commandOf = (step: ToolStep) => (step.input ?? "").replace(/^\$ /, "").split("\n")[0]!.trim() || step.title;

/** Its own description of a command, when it wrote one (else the title is the command itself). */
const commandDescription = (step: ToolStep) => (step.title && step.title !== commandOf(step) ? step.title : null);

/** A connector call's own words for what it does (use_figma's `description`). */
const describedAs = (step: ToolStep) => {
  const d = codeToolInput(step)?.description;
  return typeof d === "string" && d.trim() ? d.trim().split("\n")[0]! : null;
};

/* ---------- the stream, as phases ---------- */

export type Phase = { kind: "phase"; id: string; text: TextStep | null; tools: ToolStep[]; agents: ToolStep[] };
export type StreamItem = { kind: "step"; step: OtherStep } | Phase;

/**
 * The session's own steps as a stream: its instructions, notes and git lines as they are, and phases.
 * A sentence opens a phase; the actions after it, until the next sentence or instruction, belong to it
 * (subagent calls apart); actions with no sentence before them make a phase of their own.
 */
export function sessionStream(steps: CodeStep[], running: boolean): StreamItem[] {
  const items: StreamItem[] = [];
  for (const step of steps) {
    if (parentOf(step)) continue;
    if (step.kind === "text") {
      items.push({ kind: "phase", id: step.id, text: step, tools: [], agents: [] });
      continue;
    }
    if (step.kind === "tool") {
      const last = items.at(-1);
      const phase = last?.kind === "phase" ? last : ({ kind: "phase", id: step.id, text: null, tools: [], agents: [] } satisfies Phase);
      if (phase !== last) items.push(phase);
      (isSubagent(step) ? phase.agents : phase.tools).push(step);
      continue;
    }
    items.push({ kind: "step", step });
  }
  // At work, and nothing said yet since the last instruction: the phase under way, empty.
  if (running && items.at(-1)?.kind !== "phase") items.push({ kind: "phase", id: "live", text: null, tools: [], agents: [] });
  return items;
}

/* ---------- one action, in words ---------- */

type ActionRow = { key: string; icon: ReactNode; label: string; sub?: string; mono?: boolean; failed?: boolean };

const figmaLogo = <BrandLogo server="figma" fallback={<PaletteIcon className="size-4" />} className="size-4" />;

/** An action as a row of the unfolded list; null: bookkeeping, not shown. */
function actionRow(step: ToolStep, t: Messages, tc: { toolNames: Record<string, string> }): ActionRow | null {
  const work = codeWorkKind(step.name);
  if (!work) return null;
  const failed = step.status === "error" || step.status === "denied";
  const base = { key: step.id, failed };
  const file = <FileCodeIcon className="size-4" />;
  switch (step.name) {
    case "Read":
      return { ...base, icon: file, label: t.read(fileName(step.title)) };
    case "Grep":
      return { ...base, icon: file, label: t.search, sub: step.title, mono: true };
    case "Glob":
      return { ...base, icon: file, label: t.list, sub: step.title, mono: true };
    case "BashOutput":
      return { ...base, icon: <TerminalIcon className="size-4" />, label: t.output };
    case "WebFetch":
      return { ...base, icon: <GlobeIcon className="size-4" />, label: t.fetch(domainOf(step.title) ?? step.title) };
    case "WebSearch":
      return { ...base, icon: <GlobeIcon className="size-4" />, label: t.webSearch(step.title) };
    case "Bash":
      return { ...base, icon: <TerminalIcon className="size-4" />, label: commandDescription(step) ?? t.command, sub: commandOf(step), mono: true };
    case "Write":
      return { ...base, icon: file, label: t.write(fileName(step.title)) };
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return { ...base, icon: file, label: t.edit(fileName(step.title)) };
  }
  switch (work.kind) {
    case "figmaEdit":
      return { ...base, icon: figmaLogo, label: describedAs(step) ?? t.figmaEdit };
    case "figmaUpload":
      return { ...base, icon: <FileImageIcon className="size-4" />, label: t.figmaUpload(figmaUploadCount(step)) };
    case "figmaCapture":
      return { ...base, icon: figmaLogo, label: t.figmaCapture };
    default: {
      if (work.server === "Figma") return { ...base, icon: figmaLogo, label: describedAs(step) ?? t.figmaRead };
      const label = toolLabel(step.name, tc.toolNames);
      const server = /^mcp__(.+?)__/.exec(step.name)?.[1];
      return {
        ...base,
        icon: <BrandLogo server={server} fallback={<PlugIcon className="size-4" />} className="size-4" />,
        label: t.use(work.server ?? label.name),
        sub: label.action ?? undefined,
      };
    }
  }
}

/** The rows of a phase's actions: consecutive reads together (« Lit 2 fichiers », their names under it). */
function actionRows(steps: ToolStep[], t: Messages, tc: { toolNames: Record<string, string> }): ActionRow[] {
  const rows: ActionRow[] = [];
  let reads: ToolStep[] = [];
  const flush = () => {
    if (reads.length > 1) rows.push({ key: reads[0]!.id, icon: <FileCodeIcon className="size-4" />, label: t.readMany(reads.length), sub: reads.map((r) => fileName(r.title)).join(", ") });
    else if (reads.length === 1) rows.push(actionRow(reads[0]!, t, tc)!);
    reads = [];
  };
  for (const step of steps) {
    if (step.name === "Read") {
      reads.push(step);
      continue;
    }
    flush();
    const row = actionRow(step, t, tc);
    if (row) rows.push(row);
  }
  flush();
  return rows;
}

/** The action under way, in a sentence: « Exécute npm test », « Modifie la page Tutoriel démo dans Figma ». */
function liveText(step: ToolStep | undefined, t: Messages, tc: { toolNames: Record<string, string>; work: { working: string } }, activity: string | null) {
  if (!step) return activity || tc.work.working;
  if (step.name === "Bash") return commandDescription(step) ?? t.run(commandOf(step));
  if (isSubagent(step)) return `${t.verbs[step.name]} ${step.title}`;
  const row = actionRow(step, t, tc);
  return row?.label ?? activity ?? tc.work.working;
}

/** The action under way: the latest running one, a subagent's own before the call that started it. */
function currentTool(steps: CodeStep[]): ToolStep | undefined {
  const running = steps.filter((s): s is ToolStep => s.kind === "tool" && s.status === "running");
  return running.findLast((s) => !isSubagent(s)) ?? running.at(-1);
}

/* ---------- a phase's line ---------- */

/**
 * Figma « Phase en cours »: the action it does now, in words, shimmering after a turning loader in the
 * running colour, then how many actions the phase made so far. `spread`: the count at the far right (a card).
 */
export function LiveAction({ session, steps, count, spread }: { session: CodeSession; steps: CodeStep[]; count: number; spread?: boolean }) {
  const t = useT(messages);
  const tc = useT(codeSessions);
  const text = liveText(currentTool(steps), t, tc, session.activity);
  return (
    <div className="flex min-w-0 items-center gap-2 text-sm">
      <LoaderIcon className={cn("size-4 shrink-0 animate-spin", STATE_TONE.running)} />
      <Shimmer as="span" className="min-w-0 truncate">
        {text}
      </Shimmer>
      {count > 0 && <span className={cn("shrink-0 text-xs text-muted-foreground tabular-nums", spread && "ml-auto")}>{tc.work.actions(count)}</span>}
    </div>
  );
}

/** What a phase touched, when it says something: the sites it read, the files it changed (three, then « + N »). */
function touched(tools: ToolStep[]) {
  const domains = [...new Set(tools.flatMap((s) => (s.name === "WebFetch" ? [domainOf(s.title)] : [])).filter((d): d is string => !!d))];
  const files = [...new Set(tools.flatMap((s) => (codeWorkKind(s.name)?.kind === "edit" ? [fileName(s.title)] : [])))];
  return { domains, files };
}

/**
 * Figma « Phase terminée »: a green check, its work in one line (« 6 lectures, 4 commandes ») and a
 * chevron, what it touched beside; the line unfolds to one row per action.
 */
export function PhaseActivity({ tools }: { tools: ToolStep[] }) {
  const t = useT(messages);
  const tc = useT(codeSessions);
  const [open, setOpen] = useState(false);
  const summary = codeWorkSummary(codeWorkCounts(tools), tc.work);
  if (!summary) return null;
  const rows = actionRows(tools, t, tc);
  const { domains, files } = touched(tools);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="flex flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="-ml-2 font-normal text-muted-foreground aria-expanded:bg-muted" />}>
          <CheckCircleIcon className="text-success" />
          {summary}
          <ChevronRightIcon className={cn("transition-transform", open && "rotate-90")} />
        </CollapsibleTrigger>
        {domains.map((d) => (
          <Badge key={d} variant="secondary">
            <GlobeIcon />
            {d}
          </Badge>
        ))}
        {files.slice(0, 3).map((f) => (
          <Badge key={f} variant="secondary">
            {f}
          </Badge>
        ))}
        {files.length > 3 && <Badge variant="secondary">{t.more(files.length - 3)}</Badge>}
      </div>
      <CollapsibleContent>
        <ul className="flex flex-col divide-y rounded-lg border">
          {rows.map((r) => (
            <li key={r.key} className="flex min-w-0 items-start gap-2.5 px-3 py-2 text-sm">
              <span className="mt-0.5 flex shrink-0 text-muted-foreground">{r.icon}</span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate">{r.label}</span>
                {r.sub && <span className={cn("truncate text-xs text-muted-foreground", r.mono && "font-mono")}>{r.sub}</span>}
              </span>
              {r.failed && <CloseCircleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />}
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** « Afficher les étapes précédentes »: the phases before the last three, folded behind one row. */
export function EarlierSteps({ onShow }: { onShow: () => void }) {
  const tc = useT(codeSessions);
  return (
    <Button variant="secondary" size="sm" className="self-start font-normal text-muted-foreground" onClick={onShow}>
      <ChevronDownIcon data-icon="inline-start" />
      {tc.work.earlier}
    </Button>
  );
}

/* ---------- once it is over ---------- */

/** It is over, for its stream: ended (finished, merged, stopped, failed), or at rest with an answer or a pull request. */
export function sessionOver(s: CodeSession) {
  const state = codeSessionState(s);
  return state === "finished" || state === "merged" || state === "stopped" || state === "failed" || (state === "idle" && (!!s.result || !!s.git?.pr));
}

/** When: the hour today, the day before it otherwise (« Hier 21:59 »). */
const when = (iso: string) => {
  const date = new Date(iso);
  return date.toDateString() === new Date().toDateString() ? clockTime(date) : dividerLabel(date);
};

/** « depuis 22:50 »: when a session started, for its card in the thread. */
export function useSince(session: CodeSession) {
  return useT(codeSessions).work.since(when(session.createdAt));
}

const PR_TONE = { merged: STATE_TONE.merged, open: "text-success", closed: "text-muted-foreground" } as const;

/**
 * Figma « Résultat de session »: after its last phase, how it ended and when; its pull request (opens
 * it); all its work in one line (opens its changes when it made some).
 */
export function SessionResultCard({ session, steps, onShowChanges }: { session: CodeSession; steps: CodeStep[]; onShowChanges?: () => void }) {
  const t = useT(messages);
  const tc = useT(codeSessions);
  const state = codeSessionState(session);
  const ended = state === "stopped" || state === "failed";
  const pr = session.git?.pr;
  const work = codeWorkSummary(codeWorkCounts(steps), tc.work, true);
  const row = "flex min-w-0 items-center gap-2.5 px-4 py-3 text-sm";
  const link = "outline-none hover:bg-muted/50 focus-visible:bg-muted/50";
  return (
    <Card size="sm" className="gap-0 divide-y py-0">
      <div className={row}>
        {ended ? <CodeStateIcon state={state} /> : <CheckCircleIcon className="size-4 shrink-0 text-success" />}
        <span className={cn("font-medium", ended && STATE_TONE[state])}>{ended ? tc.states[state] : t.done}</span>
        <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{when(session.updatedAt)}</span>
      </div>
      {pr && (
        <a href={pr.url} target="_blank" rel="noreferrer" className={cn(row, link)}>
          <PullRequestIcon className={cn("size-4 shrink-0", PR_TONE[pr.state])} />
          <span className="shrink-0 font-medium">
            {tc.git.pr(pr.number)} {tc.git.prState[pr.state]}
          </span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{pr.title}</span>
          <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
        </a>
      )}
      {work &&
        (onShowChanges ? (
          <button type="button" onClick={onShowChanges} className={cn(row, link, "w-full text-left")}>
            <TerminalIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="shrink-0 font-medium">{tc.work.title}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{work}</span>
            <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
          </button>
        ) : (
          <div className={row}>
            <TerminalIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="shrink-0 font-medium">{tc.work.title}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{work}</span>
          </div>
        ))}
    </Card>
  );
}
