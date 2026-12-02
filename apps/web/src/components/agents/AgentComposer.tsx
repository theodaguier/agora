import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouteContext } from "@tanstack/react-router";
import { conversationTitle } from "@/lib/participants";
import { MAX_ATTACHMENT } from "@agora/core";
import { useEffect, useState } from "react";
import { PendingFiles, type PendingFile } from "@/components/Attachments";
import { AgentAvatar } from "@/components/AgentAvatar";
import { AttachButton, ComposerBar, ComposerBox, SendButton, composerField } from "@/components/ComposerFrame";
import { CloseIcon, FolderIcon, ChatsIcon } from "@/components/icons";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { defineMessages, useT } from "@/i18n";
import { api, conversationPath, sendMessage, uploadAttachment, type AgentSummary, type ConversationSummary } from "@/lib/api";
import { PreviewUrls } from "@/lib/preview-urls";
import { conversationsQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

const messages = defineMessages({
  en: {
    writeTo: (name: string) => `Write to ${name}`,
    placeholder: (name: string) => `New discussion with ${name}…`,
    starting: "Starting the discussion…",
    where: "Where to open it",
    direct: "Direct messages",
    removeProject: (name: string) => `Out of ${name}`,
    tooLarge: "File too large (2 GB max)",
  },
  fr: {
    writeTo: (name: string) => `Écrire à ${name}`,
    placeholder: (name: string) => `Nouvelle discussion avec ${name}…`,
    starting: "Ouverture de la discussion…",
    where: "Où l'ouvrir",
    direct: "Messages directs",
    removeProject: (name: string) => `Hors de ${name}`,
    tooLarge: "Fichier trop lourd (2 Go max)",
  },
});

const mark = (p: ConversationSummary) => (p.emoji ? <span className="mr-1 text-xs leading-none">{p.emoji}</span> : <FolderIcon />);

/**
 * « Écrire à … » under a bot's profile: a first message starts a new discussion with it, in the project
 * picked in the chip (the one it last worked in, by default), or in a chat of its own without one.
 */
export function AgentComposer({ agent, projects, className }: { agent: AgentSummary; projects: ConversationSummary[]; className?: string }) {
  const { user } = useRouteContext({ from: "/app" });
  const name = (p: ConversationSummary) => conversationTitle(p, user.id);
  const t = useT(messages);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  // Files picked before the discussion exists: uploaded to it once created, then sent with the message.
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [previews] = useState(() => new PreviewUrls());
  useEffect(() => () => previews.clear(), [previews]);
  const addFiles = (list: FileList) =>
    setFiles((xs) => [
      ...xs,
      ...Array.from(list)
        .slice(0, 10 - xs.length)
        .map((file): PendingFile => ({
          key: crypto.randomUUID(),
          file,
          previewUrl: file.type.startsWith("image/") ? previews.create(file) : undefined,
          ...(file.size > MAX_ATTACHMENT ? { status: "error" as const, error: t.tooLarge } : { status: "done" as const }),
        })),
    ]);
  const removeFile = (key: string) => {
    previews.remove(files.find((f) => f.key === key)?.previewUrl);
    setFiles((xs) => xs.filter((f) => f.key !== key));
  };
  const sendable = files.filter((f) => f.status !== "error");
  const [projectId, setProjectId] = useState<string | null>(projects[0]?.id ?? null);
  const project = projects.find((p) => p.id === projectId) ?? null;

  const start = useMutation({
    mutationFn: async ({ body, projectId, upload }: { body: string; projectId: string | null; upload: File[] }) => {
      // In a project: a new discussion there, the bot called by its mention. Otherwise a chat of its own.
      const { id } = projectId
        ? await api<{ id: string }>(conversationPath(projectId, "/discussions"), { method: "POST", body: JSON.stringify({}) })
        : await api<{ id: string }>("/conversations/chat", { method: "POST", body: JSON.stringify({ agentId: agent.id }) });
      const attachments = await Promise.all(upload.map((file) => uploadAttachment(id, file)));
      await sendMessage(id, { text: body, attachmentIds: attachments.map((a) => a.id), invocations: [], mentions: projectId ? [agent.id] : [] });
      return id;
    },
    onSuccess: async (id) => {
      setText("");
      previews.clear();
      setFiles([]);
      await qc.invalidateQueries({ queryKey: conversationsQuery.queryKey });
      void navigate({ to: "/c/$conversationId", params: { conversationId: id } });
    },
    meta: { loading: t.starting },
  });

  const canSend = (!!text.trim() || sendable.length > 0) && !start.isPending;
  const submit = () => {
    if (canSend) start.mutate({ body: text.trim(), projectId: project?.id ?? null, upload: sendable.map((f) => f.file) });
  };
  // While it sends, the files show as uploading.
  const shown = start.isPending ? files.map((f) => (f.status === "done" ? { ...f, status: "uploading" as const } : f)) : files;

  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <ComposerBox>
        <InputGroupAddon align="block-start" className="gap-2.5 text-foreground">
          <AgentAvatar agent={agent} className="size-5.5" />
          <span className="min-w-0 flex-1 truncate text-sm font-normal">{t.writeTo(agent.name)}</span>
          {projects.length > 0 && (
            <span className="flex shrink-0 items-center gap-0.5">
              <DropdownMenu>
                <DropdownMenuTrigger render={<InputGroupButton variant="secondary" size="xs" aria-label={t.where} className="font-normal" />}>
                  {project ? (
                    <>
                      {mark(project)}
                      {name(project)}
                    </>
                  ) : (
                    t.direct
                  )}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuGroup>
                    {projects.map((p) => (
                      <DropdownMenuItem key={p.id} onClick={() => setProjectId(p.id)}>
                        {mark(p)}
                        <span className="min-w-0 flex-1 truncate">{name(p)}</span>
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuItem onClick={() => setProjectId(null)}>
                      <ChatsIcon />
                      {t.direct}
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              {project && (
                <InputGroupButton size="icon-xs" aria-label={t.removeProject(name(project))} title={t.removeProject(name(project))} onClick={() => setProjectId(null)} className="text-muted-foreground">
                  <CloseIcon />
                </InputGroupButton>
              )}
            </span>
          )}
        </InputGroupAddon>
        {files.length > 0 && (
          <InputGroupAddon align="block-start">
            <PendingFiles items={shown} onRemove={removeFile} />
          </InputGroupAddon>
        )}
        <InputGroupTextarea
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            if (e.clipboardData.files.length) {
              e.preventDefault();
              addFiles(e.clipboardData.files);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={t.placeholder(agent.name)}
          aria-label={t.writeTo(agent.name)}
          className={cn(composerField, "min-h-16")}
        />
        <ComposerBar
          start={<AttachButton onFiles={addFiles} disabled={start.isPending || files.length >= 10} />}
          end={<SendButton canSend={canSend} pending={start.isPending} />}
        />
      </ComposerBox>
    </form>
  );
}
