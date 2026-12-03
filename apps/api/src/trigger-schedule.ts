import { Cron } from "croner";

/**
 * A trigger's schedule: a cron expression in five fields (minute hour day month weekday), read in a
 * time zone. A scheduled trigger is started by Agora itself (webhooks.ts runScheduledTriggers), so an
 * agent can wake itself without any outside service. A turn costs: two starts are never closer than
 * MIN_GAP_MS.
 */
export const MIN_GAP_MS = 15 * 60_000;
/** Starts looked at to measure the gap between two of them. */
const SAMPLE = 24;

export type ScheduleProblem = "fields" | "timezone" | "invalid" | "never" | "tooOften";

/** `message` is for the agent (English); the settings phrase `problem` in the viewer's language. */
export class ScheduleError extends Error {
  constructor(
    readonly problem: ScheduleProblem,
    message: string,
  ) {
    super(message);
  }
}

function cron(expr: string, timezone: string) {
  if (expr.trim().split(/\s+/).length !== 5)
    throw new ScheduleError("fields", "A schedule is a cron expression in 5 fields: minute hour day-of-month month day-of-week (e.g. 0 6 * * 1-5).");
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
  } catch {
    throw new ScheduleError("timezone", `Unknown time zone: ${timezone} (expected an IANA name such as Europe/Paris).`);
  }
  try {
    return new Cron(expr.trim(), { timezone, paused: true });
  } catch (err) {
    throw new ScheduleError("invalid", `Invalid cron expression: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The schedule checked: a valid expression and time zone, a start ahead, never two starts closer than MIN_GAP_MS. Its next starts. */
export function checkSchedule(expr: string, timezone: string, from = new Date()) {
  const runs = cron(expr, timezone).nextRuns(SAMPLE, from);
  if (!runs.length) throw new ScheduleError("never", "This schedule never fires again.");
  for (let i = 1; i < runs.length; i++) {
    if (runs[i]!.getTime() - runs[i - 1]!.getTime() < MIN_GAP_MS) throw new ScheduleError("tooOften", "A scheduled trigger can't start more than once every 15 minutes.");
  }
  return runs;
}

/** Its next start after `from`; null when none is left. */
export const nextRunOf = (expr: string, timezone: string, from = new Date()) => cron(expr, timezone).nextRun(from);
