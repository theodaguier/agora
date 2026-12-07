import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { q, remoteCommand } from "./code-machine";

/** What sshd does with the command it receives: the user's shell runs it with -c. */
const asSshd = (command: string, shell = "/bin/sh") => {
  const r = Bun.spawnSync([shell, "-c", command], { env: { HOME: process.env.HOME!, SHELL: shell, PATH: "/usr/bin:/bin" } });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};

describe("commands sent to a machine", () => {
  test("a word with quotes, dollars and spaces reaches the command as it is", () => {
    const word = `it's "quoted" $HOME \`x\` ; rm -rf /`;
    const r = asSshd(remoteCommand(`printf %s ${q(word)}`));
    expect(r.out).toBe(word);
  });

  test("the usual install directories come first on PATH", () => {
    const r = asSshd(remoteCommand('printf %s "$PATH"'));
    expect(r.out.startsWith(`${process.env.HOME}/.local/bin:${process.env.HOME}/.npm-global/bin:`)).toBe(true);
  });

  test("a run: its environment file sourced, its pid written, then the command itself", () => {
    const dir = mkdtempSync(join(tmpdir(), "agora-machine-"));
    writeFileSync(join(dir, "env"), `export AGORA_X=${q("a b'c")}\n`);
    const pid = join(dir, "pid");
    const script = `echo $$ > ${q(pid)}; cd ${q(dir)} && . ${q(join(dir, "env"))} && exec sh -c ${q('printf "%s|%s" "$AGORA_X" "$$"')}`;
    const r = asSshd(remoteCommand(script));
    const [value, execPid] = r.out.split("|");
    expect(value).toBe("a b'c");
    // exec kept the shell's pid: the pid file names the agent itself (its process group on the machine).
    expect(Bun.file(pid).size).toBeGreaterThan(0);
    expect(readFileSync(pid, "utf8").trim()).toBe(execPid);
  });
});
