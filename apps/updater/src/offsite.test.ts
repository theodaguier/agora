import { describe, expect, test } from "bun:test";
import { offsiteOverdue, type Offsite } from "./offsite";

const now = Date.parse("2026-11-30T12:00:00Z");
const hours = (n: number) => n * 60 * 60_000;
const record = (at: string | null): Offsite => ({ configured: true, at, repoBytes: 4e9, maxBytes: 20e9 });

describe("offsiteOverdue", () => {
  test("last night's run is enough", () => {
    expect(offsiteOverdue(record("2026-11-30T02:40:00Z"), now, 0)).toBe(false);
  });

  test("a missed night (stopped timer) makes it overdue", () => {
    expect(offsiteOverdue(record(new Date(now - hours(27)).toISOString()), now, 0)).toBe(true);
    expect(offsiteOverdue(record("2026-11-02T01:50:46Z"), now, 0)).toBe(true);
  });

  test("never recorded is overdue", () => {
    expect(offsiteOverdue(record(null), now, 0)).toBe(true);
  });

  test("no repository configured: nothing to run", () => {
    expect(offsiteOverdue({ ...record(null), configured: false }, now, 0)).toBe(false);
  });

  test("a failed attempt is retried after a pause, not in a loop", () => {
    expect(offsiteOverdue(record(null), now, now - hours(1))).toBe(false);
    expect(offsiteOverdue(record(null), now, now - hours(7))).toBe(true);
  });
});
