import { describe, expect, test } from "bun:test";
import { OFFSITE_STALE_MS, offsiteHealth, type Offsite } from "./offsite-health";

const now = Date.parse("2026-11-30T12:00:00Z");
const base: Offsite = { configured: true, at: "2026-11-30T02:40:00Z", repoBytes: 4e9, maxBytes: 20e9 };

describe("offsiteHealth", () => {
  test("a recent copy under the ceiling is fine", () => {
    expect(offsiteHealth(base, now, "en")).toEqual({ state: "ok", detail: "Last copy 9 hours ago, repository at 4.0 GB." });
  });

  test("an instance without off-site backups is off, not an incident", () => {
    expect(offsiteHealth({ ...base, configured: false }, now, "en").state).toBe("off");
    expect(offsiteHealth(null, now, "en").state).toBe("off");
  });

  test("configured but never recorded is down", () => {
    expect(offsiteHealth({ ...base, at: null, repoBytes: null }, now, "en").state).toBe("down");
  });

  test("a stopped timer turns it red after two missed nights", () => {
    const at = new Date(now - OFFSITE_STALE_MS + 60_000).toISOString();
    expect(offsiteHealth({ ...base, at }, now, "en").state).toBe("ok");
    const weeks = offsiteHealth({ ...base, at: "2026-11-02T01:50:46Z" }, now, "fr");
    expect(weeks.state).toBe("down");
    expect(weeks.detail).toContain("il y a 28 jours");
  });

  test("a repository the purge doesn't shrink is a warning", () => {
    const big = offsiteHealth({ ...base, repoBytes: 124.09e9 }, now, "en");
    expect(big).toEqual({ state: "warn", detail: "Repository at 124.1 GB, above 20.0 GB: old snapshots are not being purged." });
  });

  test("staleness wins over size", () => {
    expect(offsiteHealth({ ...base, at: "2026-11-02T01:50:46Z", repoBytes: 124e9 }, now, "en").state).toBe("down");
  });
});
