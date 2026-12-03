import { ScheduleError } from "./trigger-schedule";
import { createWebhook, deleteWebhook, listWebhooks, timezoneOf, updateWebhook } from "./webhooks";

/**
 * An agent's own triggers, as tools: it wakes itself on a schedule, or gives an outside service an
 * address to call, without anybody setting it up by hand. Served to every engine: the `agora` MCP
 * server for Claude Code and Codex (engine-tools.ts), the agora_triggers plugin for Hermes
 * (trigger-plugin.ts). A trigger it creates is like one made in its settings: it runs as the person
 * who asked, in their direct conversation with the agent, and that person sees and changes it there.
 *
 * Only during a turn a person started: a turn a trigger started (`webhook`) may read them but not
 * change them, so what an outside service sent can never set the agent up.
 */

/** The turn a call comes from; `webhook`: started by a trigger. */
export type TriggerTurn = { conversationId: string; agentId: string; requestedBy: string; webhook?: string };

export const TRIGGER_LIST = "trigger_list";
export const TRIGGER_CREATE = "trigger_create";
export const TRIGGER_UPDATE = "trigger_update";
export const TRIGGER_DELETE = "trigger_delete";
export const TRIGGER_TOOL_NAMES = [TRIGGER_LIST, TRIGGER_CREATE, TRIGGER_UPDATE, TRIGGER_DELETE];

const SCHEDULE_HELP =
  "Cron expression in 5 fields (minute hour day-of-month month day-of-week), e.g. `0 7 * * 1-5` for weekdays at 7:00. At most once every 15 minutes.";
const TIMEZONE_HELP = "IANA time zone the schedule is read in, e.g. Europe/Paris. Omit it: the person's own time zone.";

export const TRIGGER_TOOLS = [
  {
    name: TRIGGER_LIST,
    description: "List your triggers that belong to the person you are talking to: id, name, instructions, schedule or address, next start, on/off, last start.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: TRIGGER_CREATE,
    description:
      "Create a trigger that wakes you up on your own, without anybody writing to you. With `schedule`, Agora starts you at those times. Without it, you get an address (URL) that any outside service can call (a CI run, an alert, a form): pass it to that service yourself. Each start runs `instructions` in your direct conversation with this person, as them. Use it whenever you are asked to do something regularly, at a given time, or when something happens elsewhere.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Short name the person sees in your settings, e.g. « Morning PR review »." },
        instructions: {
          type: "string",
          description: "What you must do at each start, self-contained: the start opens a turn where these instructions are all you get (repository, what to check, where to report).",
        },
        schedule: { type: "string", description: SCHEDULE_HELP },
        timezone: { type: "string", description: TIMEZONE_HELP },
      },
      required: ["name", "instructions"],
      additionalProperties: false,
    },
  },
  {
    name: TRIGGER_UPDATE,
    description: "Change one of your triggers (id from trigger_list): its name, instructions, schedule (empty string: no schedule, only its address starts it) or time zone, or switch it off and on.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        instructions: { type: "string" },
        schedule: { type: "string", description: SCHEDULE_HELP },
        timezone: { type: "string", description: TIMEZONE_HELP },
        enabled: { type: "boolean" },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: TRIGGER_DELETE,
    description: "Delete one of your triggers for good (id from trigger_list); its address stops working.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
  },
];

/** What the agent is told, its tools named as its engine sees them (`mcp__agora__trigger_create`…). */
export const triggerNote = (tool: (name: string) => string) =>
  [
    "# Triggers",
    `You can wake yourself up without anybody writing to you. When you are asked to do something regularly, at a set time, or when something happens elsewhere, set it up yourself with ${tool(TRIGGER_CREATE)}: a \`schedule\` and Agora starts you at those times; no schedule and you get an address that an outside service calls.`,
    `Never ask the person to set it up by hand, and don't use your engine's own schedulers or cron tools: they are not kept. See and change your triggers with ${tool(TRIGGER_LIST)}, ${tool(TRIGGER_UPDATE)} and ${tool(TRIGGER_DELETE)}.`,
    "An agent with an active trigger shows a lightning bolt on its figure: it is proactive.",
  ].join("\n");

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);

function describe(t: Awaited<ReturnType<typeof listWebhooks>>[number]) {
  return {
    id: t.id,
    name: t.name,
    instructions: t.instructions,
    enabled: t.enabled,
    ...(t.schedule ? { schedule: t.schedule, timezone: t.timezone, nextRunAt: t.nextRunAt?.toISOString() ?? null } : { startedBy: "its address (an outside service calls it)" }),
    lastStart: t.lastReceivedAt ? { at: t.lastReceivedAt.toISOString(), status: t.lastStatus } : null,
  };
}

/** Runs one trigger tool for `turn`; the text is what the agent reads. Throws an Error with a message for the agent. */
export async function triggerToolCall(turn: TriggerTurn, name: string, args: Record<string, unknown>): Promise<string> {
  if (!TRIGGER_TOOL_NAMES.includes(name)) throw new Error(`Unknown tool: ${name}`);
  if (name === TRIGGER_LIST) {
    const list = await listWebhooks(turn.agentId, turn.requestedBy);
    return list.length ? JSON.stringify(list.map(describe), null, 2) : "No trigger yet for this person.";
  }
  if (turn.webhook) throw new Error("A turn started by a trigger can't create, change or delete triggers: only a person can ask for that, in a conversation.");
  try {
    if (name === TRIGGER_CREATE) {
      const title = str(args.name, 120);
      const instructions = str(args.instructions, 4000);
      if (!title || !instructions) throw new Error("name and instructions are required.");
      const created = await createWebhook(turn.agentId, turn.requestedBy, {
        name: title,
        instructions,
        schedule: str(args.schedule, 200) || null,
        timezone: str(args.timezone, 100) || null,
      });
      if (!created) throw new Error("This person can't use you: no trigger created.");
      if (created.nextRunAt) {
        const tz = str(args.timezone, 100) || (await timezoneOf(turn.requestedBy));
        return `Trigger created (id ${created.id}). Next start: ${created.nextRunAt.toISOString()} (UTC; schedule read in ${tz}). Each start runs its instructions in your direct conversation with this person.`;
      }
      return [
        `Trigger created (id ${created.id}). Its address, shown only now:`,
        created.url,
        "Give it to the service that will call it (an HTTP POST; its body reaches you as data). Anyone holding it can start you: never write it in a public place.",
      ].join("\n");
    }
    const id = str(args.id, 100);
    if (!id) throw new Error("id is required.");
    if (name === TRIGGER_DELETE) {
      return (await deleteWebhook(turn.agentId, id, turn.requestedBy)) ? "Trigger deleted." : "No such trigger of yours for this person (see trigger_list).";
    }
    const patch = {
      ...(str(args.name, 120) && { name: str(args.name, 120)! }),
      ...(str(args.instructions, 4000) && { instructions: str(args.instructions, 4000)! }),
      ...(typeof args.schedule === "string" && { schedule: str(args.schedule, 200) || null }),
      ...(typeof args.timezone === "string" && { timezone: str(args.timezone, 100) || null }),
      ...(typeof args.enabled === "boolean" && { enabled: args.enabled }),
    };
    if (!Object.keys(patch).length) throw new Error("Nothing to change.");
    if (!(await updateWebhook(turn.agentId, id, patch, turn.requestedBy))) return "No such trigger of yours for this person (see trigger_list).";
    const [after] = (await listWebhooks(turn.agentId, turn.requestedBy)).filter((t) => t.id === id);
    return `Trigger updated:\n${JSON.stringify(after ? describe(after) : { id }, null, 2)}`;
  } catch (err) {
    if (err instanceof ScheduleError) throw new Error(err.message);
    throw err;
  }
}
