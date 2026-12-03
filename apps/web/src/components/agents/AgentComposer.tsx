import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouteContext } from "@tanstack/react-router";
import { conversationTitle } from "@/lib/participants";
import { MAX_ATTACHMENT } from "@agora/core";
import { useEffect, useState } from "react";
import { PendingFiles, type PendingFile } from "@/components/Attachments";
import { ParticipantAvatar } from "@/components/ConversationAvatar";
import { AttachButton, ComposerBar, ComposerBox, SendButton, composerField } from "@/components/ComposerFrame";
import { ChatsIcon, ChevronDownIcon, CloseIcon, FolderIcon } from "@/components/icons";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { defineMessages, useT } from "@/i18n";
import { api, conversationPath, sendMessage, uploadAttachment, type ConversationSummary } from "@/lib/api";
import type { Participant } from "@/lib/participants";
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
 * A first message starts a new discussion with a bot or a colleague. With a bot: in the project picked in
 * the chip (the one it last worked in, by default), or in a chat of its own without one; with a colleague,
 * your direct conversation. Under a bot's profile it says « Écrire à … » over the field; in a new discussion
 * (`recipient`: the recipient's chip) the chips sit in the bar, after « + ».
 */
export function AgentComposer({
  to,
  projects,
  defaultProjectId,
  recipient,
  placeholder,
  onStarted,
  className,
}: {
  to: Participant;
  projects: ConversationSummary[];
  /** The project picked at first, when the bot is in it; otherwise the one it last worked in. */
  defaultProjectId?: string | null;
  recipient?: React.ReactNode;
  placeholder?: string;
  /** Where to go once it exists (its own page by default). */
  onStarted?: (conversationId: string) => void;
  className?: string;
}) {
  const { user } = useRouteContext({ from: "/app" });
  const name = (p: ConversationSummary) => conversationTitle(p, user.id);
  const t = useT(messages);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const toName = to.kind === "agent" ? to.agent.name : to.person.name;
  // A colleague is written to in your direct conversation: no project to pick.
  const places = to.kind === "agent" ? projects : [];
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
  const projectFor = () => (defaultProjectId && places.some((p) => p.id === defaultProjectId) ? defaultProjectId : places[0]?.id) ?? null;
  const [projectId, setProjectId] = useState<string | null>(projectFor);
  // Another recipient: its own projects, the text typed so far kept.
  const toKey = to.kind === "agent" ? `a:${to.agent.id}` : `u:${to.person.id}`;
  const [shownFor, setShownFor] = useState(toKey);
  if (shownFor !== toKey) {
    setShownFor(toKey);
    setProjectId(projectFor());
  }
  const project = places.find((p) => p.id === projectId) ?? null;

  const start = useMutation({
    mutationFn: async ({ body, projectId, upload }: { body: string; projectId: string | null; upload: File[] }) => {
      // In a project: a new discussion there, the bot called by its mention. Otherwise a chat of its own,
      // or your conversation with the colleague.
      const { id } = projectId
        ? await api<{ id: string }>(conversationPath(projectId, "/discussions"), { method: "POST", body: JSON.stringify({}) })
        : to.kind === "agent"
          ? await api<{ id: string }>("/conversations/chat", { method: "POST", body: JSON.stringify({ agentId: to.agent.id }) })
          : await api<{ id: string }>("/conversations/direct", { method: "POST", body: JSON.stringify({ userId: to.person.id }) });
      const attachments = await Promise.all(upload.map((file) => uploadAttachment(id, file)));
      await sendMessage(id, { text: body, attachmentIds: attachments.map((a) => a.id), invocations: [], mentions: projectId && to.kind === "agent" ? [to.agent.id] : [] });
      return id;
    },
    onSuccess: async (id) => {
      setText("");
      previews.clear();
      setFiles([]);
      await qc.invalidateQueries({ queryKey: conversationsQuery.queryKey });
      if (onStarted) onStarted(id);
      else void navigate({ to: "/c/$conversationId", params: { conversationId: id } });
    },
    meta: { loading: t.starting },
  });

  const canSend = (!!text.trim() || sendable.length > 0) && !start.isPending;
  const submit = () => {
    if (canSend) start.mutate({ body: text.trim(), projectId: project?.id ?? null, upload: sendable.map((f) => f.file) });
  };
  // Where the discussion opens: one of the bot's projects, or a chat of its own.
  const projectMenu = (trigger: React.ReactElement, label: React.ReactNode) => (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger}>{label}</DropdownMenuTrigger>
      <DropdownMenuContent align={recipient ? "start" : "end"} className="w-56">
        <DropdownMenuGroup>
          {places.map((p) => (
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
  );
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
        {!recipient && (
          <InputGroupAddon align="block-start" className="gap-2.5 text-foreground">
            <ParticipantAvatar p={to} className="size-5.5" />
            <span className="min-w-0 flex-1 truncate text-sm font-normal">{t.writeTo(toName)}</span>
            {places.length > 0 && (
              <span className="flex shrink-0 items-center gap-0.5">
                {projectMenu(
                  <InputGroupButton variant="secondary" size="xs" aria-label={t.where} className="font-normal" />,
                  project ? (
                    <>
                      {mark(project)}
                      {name(project)}
                    </>
                  ) : (
                    t.direct
                  ),
                )}
                {project && (
                  <InputGroupButton size="icon-xs" aria-label={t.removeProject(name(project))} title={t.removeProject(name(project))} onClick={() => setProjectId(null)} className="text-muted-foreground">
                    <CloseIcon />
                  </InputGroupButton>
                )}
              </span>
            )}
          </InputGroupAddon>
        )}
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
          placeholder={placeholder ?? t.placeholder(toName)}
          aria-label={t.writeTo(toName)}
          className={cn(composerField, "min-h-16")}
        />
        <ComposerBar
          start={
            <>
              <AttachButton onFiles={addFiles} disabled={start.isPending || files.length >= 10} />
              {recipient}
              {recipient &&
                places.length > 0 &&
                projectMenu(
                  <InputGroupButton size="sm" aria-label={t.where} className="min-w-0 shrink-0 font-normal" />,
                  <>
                    {project ? (
                      <>
                        {mark(project)}
                        {name(project)}
                      </>
                    ) : (
                      t.direct
                    )}
                    <ChevronDownIcon className="text-muted-foreground" />
                  </>,
                )}
            </>
          }
          end={<SendButton canSend={canSend} pending={start.isPending} />}
        />
      </ComposerBox>
    </form>
  );
}
