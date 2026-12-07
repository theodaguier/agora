import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commitMaterial, onPlace, writeCredentials, type GitPlace } from "./code-git";

/**
 * A session on a machine (code-machine.ts): its git commands and files go through the place it runs
 * on, never to the server's disk. Here the "machine" is a folder of this one, reached only through
 * the place, which records what went through it.
 */

const sh = (cwd: string, ...args: string[]) => {
  const r = Bun.spawnSync(["git", ...args], { cwd, env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" } });
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return r.stdout.toString();
};

function recordingPlace() {
  const calls: { git: string[][]; reads: string[]; writes: string[] } = { git: [], reads: [], writes: [] };
  const place: GitPlace = {
    git: async (cwd, args) => {
      calls.git.push(args);
      const r = Bun.spawnSync(["git", ...args], { cwd, env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" } });
      return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
    },
    read: async (path) => {
      calls.reads.push(path);
      return existsSync(path) ? readFileSync(path, "utf8") : null;
    },
    write: async (path, text) => {
      calls.writes.push(path);
      mkdirSync(join(path, ".."), { recursive: true });
      writeFileSync(path, text);
    },
  };
  return { place, calls };
}

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "agora-place-"));
  sh(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "README.md"), "hello\n");
  sh(dir, "add", ".");
  sh(dir, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "init");
  return dir;
}

describe("a session's git on its machine (onPlace)", () => {
  test("the credentials and their exclusion are written through the machine", async () => {
    const dir = repo();
    const { place, calls } = recordingPlace();
    const text = await onPlace(place, () => writeCredentials(dir, "API_KEY=secret\n"));
    expect(text).toContain(".env");
    expect(calls.writes).toEqual([join(dir, ".git", "info", "exclude"), join(dir, ".env")]);
    expect(calls.git.some((a) => a[0] === "ls-files")).toBe(true);
    expect(readFileSync(join(dir, ".env"), "utf8")).toContain("API_KEY=secret");
    expect(readFileSync(join(dir, ".git", "info", "exclude"), "utf8")).toMatch(/^\/\.env$/m);
  });

  test("what a commit would hold is read through the machine", async () => {
    const dir = repo();
    writeFileSync(join(dir, "README.md"), "hello\nworld\n");
    const { place, calls } = recordingPlace();
    const material = await onPlace(place, () => commitMaterial(dir));
    expect(material.diff).toContain("+world");
    expect(calls.git.length).toBeGreaterThan(0);
  });

  test("outside onPlace, nothing goes through it", async () => {
    const dir = repo();
    const { calls } = recordingPlace();
    await writeCredentials(dir, "A=1\n");
    expect(calls.git).toEqual([]);
    expect(calls.writes).toEqual([]);
  });
});
