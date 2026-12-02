import { useNavigate } from "@tanstack/react-router";
import { codeSessionState, plainPreview, type CodeSession } from "@agora/core";
import type { ReactNode } from "react";
import { CodeStateIcon, STATE_TONE } from "@/components/CodeSessionMarks";
import { FolderIcon } from "@/components/icons";
import { PaneBody, PaneGroup, PaneHeader, paneRow, RowText } from "@/components/TwoPane";
import { defineMessages, useT } from "@/i18n";
import { useEventText } from "@/i18n/events";
import type { ConversationSummary } from "@/lib/api";
import { listTime } from "@/lib/dates";
import { cn } from "@/lib/utils";

const messages = defineMessages({
  en: { running: "In progress", discussions: "Discussions" },
  fr: { running: "En cours", discussions: "Discussions" },
});

export type NamedConversation = ConversationSummary & { name: string };

/** The project's own thread first in its name (« Général »), then its discussions, the last active first. */
export function projectThreads(project: NamedConversation, discussions: NamedConversation[], general: string) {
  return [{ ...project, name: general }, ...discussions].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

/** Its sessions still under way: working, or waiting for an answer. */
export const runningSessions = (sessions: CodeSession[]) =>
  sessions.filter((s) => {
    const state = codeSessionState(s);
    return state === "running" || state === "waiting";
  });

/**
 * Figma « V3 · Projet » (749:348), the list pane: the project's emoji and name with its actions, its code
 * sessions under way, then its discussions (the project's own thread among them), the open one highlighted.
 */
export function ProjectListPane({
  project,
  threads,
  sessions,
  selectedId,
  onSelect,
  actions,
}: {
  project: NamedConversation;
  threads: NamedConversation[];
  sessions: CodeSession[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  actions: ReactNode;
}) {
  const t = useT(messages);
  const navigate = useNavigate();
  const eventText = useEventText();
  return (
    <>
      <PaneHeader
        lead={project.emoji ? <span className="text-base leading-none">{project.emoji}</span> : <FolderIcon className="size-4 text-muted-foreground" />}
        title={project.name}
        action={actions}
      />
      <PaneBody>
        {sessions.length > 0 && (
          <PaneGroup label={t.running} count={sessions.length}>
            {sessions.map((s) => {
              const state = codeSessionState(s);
              return (
                <button
                  key={s.id}
                  type="button"
                  className={paneRow()}
                  onClick={() => void navigate({ to: "/c/$conversationId/code/$sessionId", params: { conversationId: s.conversationId, sessionId: s.id } })}
                >
                  <CodeStateIcon state={state} />
                  <span className="min-w-0 flex-1 truncate">{s.title}</span>
                  {state === "running" && s.activity && <span className={cn("max-w-32 shrink-0 truncate text-xs", STATE_TONE[state])}>{s.activity}</span>}
                </button>
              );
            })}
          </PaneGroup>
        )}
        <PaneGroup label={t.discussions} count={threads.length}>
          {threads.map((d) => (
            <button
              key={d.id}
              type="button"
              aria-current={d.id === selectedId ? "page" : undefined}
              className={paneRow(d.id === selectedId, "items-start")}
              onClick={() => onSelect(d.id)}
            >
              <RowText
                title={d.name}
                time={listTime(new Date(d.lastAt))}
                preview={d.preview ? plainPreview(eventText(d.preview.text, d.preview.event)) : undefined}
              />
            </button>
          ))}
        </PaneGroup>
      </PaneBody>
    </>
  );
}
