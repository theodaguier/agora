import { describe, expect, test } from "bun:test";
import { checkSchedule, nextRunOf, ScheduleError } from "./trigger-schedule";

const problem = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    return err instanceof ScheduleError ? err.problem : "other";
  }
  return null;
};

describe("checkSchedule", () => {
  const from = new Date("2026-12-03T10:00:00Z");

  test("reads the schedule in its time zone", () => {
    const [first, second] = checkSchedule("0 7 * * *", "Europe/Paris", from);
    expect(first!.toISOString()).toBe("2026-12-04T06:00:00.000Z");
    expect(second!.toISOString()).toBe("2026-12-05T06:00:00.000Z");
    expect(checkSchedule("0 7 * * *", "America/New_York", from)[0]!.toISOString()).toBe("2026-12-03T12:00:00.000Z");
  });

  test("weekdays only", () => {
    // 2026-12-05 is a Saturday: Friday's start, then Monday's.
    const runs = checkSchedule("30 6 * * 1-5", "UTC", new Date("2026-12-04T07:00:00Z"));
    expect(runs[0]!.toISOString()).toBe("2026-12-07T06:30:00.000Z");
  });

  test("refuses what isn't a 5-field cron, an unknown zone, or starts closer than 15 minutes", () => {
    expect(problem(() => checkSchedule("0 7 * *", "UTC"))).toBe("fields");
    expect(problem(() => checkSchedule("0 0 7 * * *", "UTC"))).toBe("fields");
    expect(problem(() => checkSchedule("0 7 * * *", "Mars/Olympus"))).toBe("timezone");
    expect(problem(() => checkSchedule("0 99 * * *", "UTC"))).toBe("invalid");
    expect(problem(() => checkSchedule("*/5 * * * *", "UTC"))).toBe("tooOften");
    expect(problem(() => checkSchedule("0,10 9 * * *", "UTC"))).toBe("tooOften");
    expect(problem(() => checkSchedule("*/15 * * * *", "UTC"))).toBeNull();
  });
});

test("nextRunOf: the start after the one that just ran", () => {
  expect(nextRunOf("0 7 * * *", "UTC", new Date("2026-12-04T07:00:00Z"))!.toISOString()).toBe("2026-12-05T07:00:00.000Z");
});
