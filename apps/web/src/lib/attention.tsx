import { toast } from "sonner";
import { codeSessionState, type CodeSession, type CodeSessionState } from "@agora/core";
import { codeSessions } from "@agora/core/i18n";
import { AgentAvatar } from "@/components/AgentAvatar";
import { CodeStateIcon } from "@/components/CodeSessionMarks";
import { tr } from "@/i18n";
import type { Author, Message } from "./api";
import { sideOf, updateSide } from "./conversation-side";
import { notifySystem } from "./native";

/**
 * Figma « Toast » (Desktop 11): what happens away from your eyes comes to you. A code session of yours
 * waits for you, is done, merged or failed; a bot answers you in another conversation. Same toast for
 * both: its mark, who and what, one action. Nothing for what is already on screen.
 */

const conversationOnScreen = (conversationId: string) => !document.hidden && window.location.pathname === `/c/${conversationId}`;

const sessionOnScreen = (s: Pick<CodeSession, "id" | "conversationId">) => conversationOnScreen(s.conversationId) && sideOf(s.conversationId).codeSession === s.id;

async function go(conversationId: string) {
  const { router } = await import("@/router");
  void router.navigate({ to: "/c/$conversationId", params: { conversationId } });
}

/** Opens a session beside its conversation's thread, as its row in Sessions does. */
export function openCodeSession(s: Pick<CodeSession, "id" | "conversationId">) {
  updateSide(s.conversationId, (side) => ({ ...side, panel: null, previewKey: null, codeTabs: side.codeTabs.includes(s.id) ? side.codeTabs : [...side.codeTabs, s.id], codeSession: s.id }));
  void go(s.conversationId);
}

const TOLD: CodeSessionState[] = ["waiting", "finished", "merged", "failed"];

/** A session of yours reached a state worth telling (from another one): its toast, unless it is on screen. */
export function notifyCodeSession(session: CodeSession, before: CodeSessionState | undefined) {
  const state = codeSessionState(session);
  if (!before || state === before || !TOLD.includes(state)) return;
  const t = tr(codeSessions);
  // Figma « Agora v3 · toasts »: the session's name as the title, its state then what it says underneath.
  const said = state === "waiting" ? (session.question?.text ?? session.approval?.title) : (session.result?.split("\n", 1)[0] ?? undefined);
  const head = t.notify.state[state as "waiting" | "finished" | "merged" | "failed"];
  const description = said ? t.notify.said(head, said) : head;
  // Away from the window (the desktop app behind another one), the system says only what waits for you
  // (Figma « Accueil », 5): what ended goes quietly to the Accueil.
  if (state === "waiting" || state === "failed") notifySystem(session.title, description, `code:${session.id}`);
  if (sessionOnScreen(session)) return;
  toast(session.title, {
    id: `code:${session.id}`,
    description: description.length > 140 ? `${description.slice(0, 139)}…` : description,
    icon: <CodeStateIcon state={state} />,
    duration: state === "waiting" ? 12_000 : 6_000,
    action: { label: state === "waiting" ? t.notify.reply : t.notify.open, onClick: () => openCodeSession(session) },
  });
}

/** Bot messages each conversation's toast stands for, until it goes away: they are counted, not stacked. */
const unseen = new Map<string, number>();

/**
 * A bot's message for you, in a conversation you are not looking at (no system notification: an answer
 * informs, it doesn't wait for you; what asks for you reaches the Accueil and the app's icon): one toast per conversation, which
 * the next messages update in place (so a reply in three messages, or a return to the tab, is one toast).
 * `where` names a group conversation; null for a direct one, the bot's name saying it already.
 */
export function notifyBotMessage(conversationId: string, message: Message, where: string | null) {
  const author = message.author as Author;
  if (author?.kind !== "agent" || message.kind !== "bot" || !message.text.trim()) return;
  const t = tr(codeSessions).notify;
  const flat = message.text.replace(/\s+/g, " ").trim();
  const text = where ? t.said(author.name, flat) : flat;
  if (conversationOnScreen(conversationId)) return;
  const count = (unseen.get(conversationId) ?? 0) + 1;
  unseen.set(conversationId, count);
  const title = count === 1 ? (where ?? author.name) : where ? t.messagesIn(count, where) : t.messagesFrom(count, author.name);
  const forget = () => unseen.delete(conversationId);
  toast(title, {
    id: `chat:${conversationId}`,
    description: text.length > 140 ? `${text.slice(0, 139)}…` : text,
    icon: <AgentAvatar agent={author} className="size-5" />,
    duration: 8_000,
    onDismiss: forget,
    onAutoClose: forget,
    action: {
      label: t.open,
      onClick: () => {
        forget();
        void go(conversationId);
      },
    },
  });
}
