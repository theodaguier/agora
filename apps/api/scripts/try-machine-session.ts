/**
 * Manual end-to-end check of code sessions on a machine (code-machine.ts), against a real machine.
 * Not a test: it needs the machine, its Orca running, and Agora's key authorized there.
 *
 *   bun scripts/try-machine-session.ts setup <name> <user@host>     declare the machine, print its public key
 *   bun scripts/try-machine-session.ts check <name>                 test it, check its tools, give it code sessions
 *   bun scripts/try-machine-session.ts run <name> <conversationId> <owner email> <repo> <task>
 *   bun scripts/try-machine-session.ts clean <sessionId>            remove its worktree, delete it
 */
import { eq } from "drizzle-orm";
import { db, schema } from "../src/db";
import { codeMachine, probeCodeMachine } from "../src/code-machine";
import { createHost, testHost } from "../src/ssh";
import { deleteCodeSession, getCodeSession, removeCodeSessionWorktree, runGitAction, sendToCodeSession, startCodeSession } from "../src/code-sessions";

const [cmd, ...args] = process.argv.slice(2);

async function main() {
  if (cmd === "setup") {
    const [name, address] = args;
    const [username, host] = address!.split("@");
    const h = await createHost({ name: name!, host: host!, port: 22, username: username!, description: "Essai des sessions sur machine", excludedAgentIds: [] }, null);
    console.log(h.publicKey);
    return;
  }
  if (cmd === "check") {
    const [h] = await db.select().from(schema.sshHost).where(eq(schema.sshHost.name, args[0]!));
    console.log("test:", await testHost(h!.id));
    const [fresh] = await db.select().from(schema.sshHost).where(eq(schema.sshHost.id, h!.id));
    console.log("tools:", await probeCodeMachine(fresh!));
    await db.update(schema.sshHost).set({ codeSessions: true }).where(eq(schema.sshHost.id, h!.id));
    return;
  }
  if (cmd === "run") {
    const [name, conversationId, email, repo, task] = args;
    const host = await codeMachine({ name });
    const [owner] = await db.select().from(schema.user).where(eq(schema.user.email, email!));
    const started = await startCodeSession({ conversationId: conversationId!, agentId: null, requestedBy: owner!.id, by: owner!.name, botName: null, announce: false, title: "Essai Orca", task: task!, repo, host });
    console.log("started", started.id, started.machine, started.cwd);
    const until = Date.now() + 15 * 60_000;
    let last = 0;
    while (Date.now() < until) {
      await Bun.sleep(3_000);
      const s = await getCodeSession(started.id);
      for (const st of s.steps.slice(last)) {
        const line = st.kind === "tool" ? `tool ${st.name} ${st.status}: ${st.title}` : st.kind === "text" ? `text: ${st.text.slice(0, 300)}` : st.kind === "git" ? `git ${st.action} ${st.ok ? "ok" : "FAILED"}: ${st.text}` : st.kind === "notice" ? `notice ${st.code}: ${st.text ?? ""}` : st.kind;
        console.log(" ", line);
      }
      last = s.steps.length;
      if (s.status !== "running" && s.status !== "waiting") {
        console.log("status:", s.status, "cwd:", s.cwd, "account:", s.account);
        console.log("git:", JSON.stringify({ branch: s.git?.branch, changes: s.git?.changes, files: s.git?.files, repo: s.git?.repo }));
        console.log("result:", s.result?.slice(0, 500));
        process.exit(0);
      }
    }
    console.log("timed out");
    process.exit(1);
  }
  if (cmd === "follow") {
    // A second instruction to the warm process, a commit from the panel, the worktree removed, the session deleted.
    const [name, conversationId, email, repo] = args;
    const host = await codeMachine({ name });
    const [owner] = await db.select().from(schema.user).where(eq(schema.user.email, email!));
    const s1 = await startCodeSession({ conversationId: conversationId!, agentId: null, requestedBy: owner!.id, by: owner!.name, botName: null, announce: false, title: "Essai Orca suite", task: "Crée un fichier agora.txt contenant « un ». Ne committe rien.", repo, host });
    await settled(s1.id);
    await sendToCodeSession(s1.id, "Ajoute une deuxième ligne « deux » à agora.txt. Ne committe rien.", owner!.name);
    const s2 = await settled(s1.id);
    console.log("after follow-up:", s2.status, JSON.stringify(s2.git?.files));
    const c = await runGitAction(s1.id, { action: "commit", message: "test: agora.txt" }, owner!.name);
    console.log("after commit:", c.git?.changes, c.git?.lastCommit, c.git?.ahead);
    const r = await removeCodeSessionWorktree(s1.id, owner!.name);
    console.log("worktree:", r.worktree);
    await deleteCodeSession(s1.id);
    console.log("deleted");
    process.exit(0);
  }
  if (cmd === "clean") {
    const s = await getCodeSession(args[0]!);
    const [owner] = s.requestedBy ? await db.select().from(schema.user).where(eq(schema.user.id, s.requestedBy)) : [];
    if (s.worktree && !s.worktree.removedAt) console.log("worktree:", (await removeCodeSessionWorktree(s.id, owner?.name ?? "test")).worktree);
    await deleteCodeSession(s.id);
    console.log("deleted");
    process.exit(0);
  }
  console.log("usage: setup | check | run | clean");
}

async function settled(id: string) {
  for (;;) {
    await Bun.sleep(3_000);
    const s = await getCodeSession(id);
    if (s.status !== "running" && s.status !== "waiting") {
      console.log(" ", s.status, "|", s.result?.split("\n")[0]?.slice(0, 200));
      return s;
    }
  }
}

await main();
process.exit(0);
