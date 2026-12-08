import { rankByQuery } from "@agora/core";
import { useQuery } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { ChartIcon, ClockIcon, CloseIcon, FilesIcon, LayersIcon, MaximizeIcon, ModelsIcon, PackageIcon, PlugIcon, PlusIcon, RedoIcon, SettingsIcon, TrashIcon } from "@/components/icons";
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref, type RefObject } from "react";
import { Badge } from "@/components/ui/badge";
import { InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { defineMessages, useT } from "@/i18n";
import { invocationKey, retryLast, sessionCommand, uploadAttachment, type AgentSummary, type Attachment, type Invocation, type ReplyTo } from "@/lib/api";
import { ALL_HANDLE, MAX_ATTACHMENT } from "@agora/core";
import { allMentionable, MentionText, splitMentions } from "@/lib/mentions";
import { personMentionables, usePeople } from "@/lib/people";
import { AwayNotice } from "@/components/AwayNotice";
import { useDraft } from "@/lib/drafts";
import { commandsQuery, routinesQuery } from "@/lib/queries";
import { scheduleLabel } from "@/lib/routines";
import { openSettings } from "@/lib/settings";
import { cn } from "@/lib/utils";
import { PreviewUrls } from "@/lib/preview-urls";
import { AgentAvatar } from "./AgentAvatar";
import { confirmAction } from "@/lib/confirm";
import { ContextDialog } from "./ContextDialog";
import { PendingFiles, type PendingFile } from "./Attachments";
import { PersonAvatar } from "./ConversationAvatar";
import { QuoteBlock } from "./MessageParts";
import { ModelPicker } from "./ModelPicker";
import { AttachButton, ComposerBar, ComposerBox, SendButton, composerField, type AttachHandle } from "./ComposerFrame";
import { SlashMenu, type SlashItem } from "./SlashMenu";
import { TemplateMenuItems, TemplatesDialog } from "./video/VideoTemplates";
import { useVideoTemplates } from "@/lib/video";
import type { VideoTemplate } from "@/lib/api";
import { toastError } from "@/lib/feedback";

const messages = defineMessages({
  en: {
    tooLarge: "File too large (2 GB max)",
    uploadFailed: "Upload failed",
    mentionHint: "Ask it to reply",
    relayHint: "Pass it a message",
    allHint: "The relevant bots reply",
    attachFiles: "Attach files",
    attachHint: "Images, PDFs, spreadsheets…",
    chooseModel: "Choose model",
    chooseModelHint: "For this thread",
    agentSettings: "Agent settings",
    administration: "Administration",
    cmdNew: "Fresh context: the bot forgets this thread, messages stay visible",
    cmdClear: "Same as /new",
    cmdCompact: "Summarize the thread, then go on with a fresh context",
    cmdRetry: "Answer my last message again",
    cmdContext: "How full the bot's context is",
    newTitle: "Start a fresh context?",
    newBody: "The bot will forget everything said in this thread. Messages stay visible.",
    newAction: "Start over",
    remove: (name: string) => `Remove ${name}`,
    removeMoment: "Don't attach this moment",
  },
  fr: {
    tooLarge: "Fichier trop lourd (2 Go max)",
    uploadFailed: "Envoi impossible",
    mentionHint: "Le faire répondre",
    relayHint: "Lui transmettre",
    allHint: "Les bots concernés répondent",
    attachFiles: "Joindre des fichiers",
    attachHint: "Images, PDF, tableurs…",
    chooseModel: "Choisir le modèle",
    chooseModelHint: "Pour ce fil",
    agentSettings: "Paramètres de l'agent",
    administration: "Administration",
    cmdNew: "Nouveau contexte : le bot oublie ce fil, les messages restent affichés",
    cmdClear: "Comme /new",
    cmdCompact: "Résume le fil, puis continue sur un contexte neuf",
    cmdRetry: "Relancer la réponse à mon dernier message",
    cmdContext: "Remplissage du contexte du bot",
    newTitle: "Démarrer un nouveau contexte ?",
    newBody: "Le bot oubliera tout ce qui s'est dit dans ce fil. Les messages restent affichés.",
    newAction: "Recommencer",
    remove: (name: string) => `Retirer ${name}`,
    removeMoment: "Ne pas joindre ce moment",
  },
});

/** What the message is about, beside the editor: a moment, a zone, a format (shown as chips, each removable). */
export type ComposerContextChip = { key: string; label: string; icon: "clock" | "zone" | "format" };

export type ComposerHandle = {
  addFiles: (files: FileList | File[]) => void;
  /** Adds a skill, connector or routine chip to the message being written. */
  addInvocation: (invocation: Invocation) => void;
  focus: () => void;
};

const replyMessages = defineMessages({
  en: { cancelReply: "Cancel reply" },
  fr: { cancelReply: "Annuler la réponse" },
});

const MAX_INVOCATIONS = 5;

type Props = {
  conversationId: string;
  placeholder: string;
  /** Direct conversation with a bot: "/" (skills, MCP, routines) and model choice. In a group, "/" offers the bots' skills. */
  botTools: boolean;
  /** Bots that can be called with "@": the group's, or in a direct conversation your other bots, which the bot passes the message to. */
  mentionables?: AgentSummary[];
  onSend: (text: string, attachments: (Attachment & { previewUrl?: string })[], invocations: Invocation[], mentions: string[], extra: { templateId?: string }) => void;
  /** Beside the video editor: what the message will point at. */
  contextChips?: ComposerContextChip[];
  onRemoveContext?: (key: string) => void;
  onTyping?: () => void;
  /** Message being answered, shown above the field until sent or cancelled. */
  replyTo?: ReplyTo | null;
  onCancelReply?: () => void;
  /** A reply you asked for is being written: with the field empty, the send button stops it. */
  onStop?: () => void;
  stopLabel?: string;
  /** The colleague of a direct conversation: warned about if they can't be disturbed, like mentioned ones. */
  recipientId?: string;
  /** At the top of the box, above everything: the messages waiting for the agent (QueueList). */
  queue?: ReactNode;
  ref?: Ref<ComposerHandle>;
};

const mentionPattern = (name: string) => new RegExp(`@${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "iu");

type Token = { trigger: "/" | "@"; query: string; start: number; end: number };

/** "/xxx" or "@xxx" word being typed just before the caret. */
function currentToken(text: string, caret: number, withSlash: boolean, withMention: boolean): Token | null {
  const before = text.slice(0, caret);
  const slash = withSlash ? before.match(/(^|\s)\/([\w.-]*)$/) : null;
  if (slash) return { trigger: "/", query: slash[2]!, start: caret - slash[2]!.length - 1, end: caret };
  // Bot names can contain spaces ("@Agent Immobilier").
  const at = withMention ? before.match(/(^|\s)@([^@\n]{0,40})$/) : null;
  if (at) return { trigger: "@", query: at[2]!, start: caret - at[2]!.length - 1, end: caret };
  return null;
}

// Stable default, so the memos that depend on it don't recompute every render.
const noMentionables: AgentSummary[] = [];

const fieldSizing = typeof CSS !== "undefined" && CSS.supports("field-sizing", "content");

/**
 * The field grows with its text, up to 12 rem (max-h-48): by CSS (`field-sizing`) where the browser can, without
 * relaying the thread out on each keystroke; measured here otherwise.
 */
function useAutosize(area: RefObject<HTMLTextAreaElement | null>, text: string) {
  useLayoutEffect(() => {
    const el = area.current;
    if (!el || fieldSizing) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 192)}px`;
  }, [area, text]);
}

/** "@" suggestions: "@all" and the bots that can be called here, then colleagues, best handle matches first. */
/** `relay`: a direct conversation, where a bot mentioned gets the message through the one you talk to (no "@all"). */
function mentionItems(q: string, mentionables: AgentSummary[], people: ReturnType<typeof usePeople>, t: { mentionHint: string; relayHint: string; allHint: string }, relay: boolean): SlashItem[] {
  const all: SlashItem[] = !relay && mentionables.length > 1 && ALL_HANDLE.startsWith(q) ? [{ key: "all", kind: "agent", name: ALL_HANDLE, description: t.allHint }] : [];
  const bots = mentionables
    .filter((a) => a.name.toLowerCase().startsWith(q) || (!q.includes(" ") && a.name.toLowerCase().includes(q)))
    .map((a) => ({
      key: `agent:${a.id}`,
      kind: "agent" as const,
      name: a.name,
      description: relay ? t.relayHint : t.mentionHint,
      media: <AgentAvatar agent={a} className="size-5" />,
    }));
  const colleagues = people
    .filter((p) => p.handle.startsWith(q) || p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)))
    .sort((a, b) => Number(!a.handle.startsWith(q)) - Number(!b.handle.startsWith(q)) || a.handle.length - b.handle.length)
    .map((p) => ({
      key: `person:${p.id}`,
      kind: "person" as const,
      name: p.handle,
      description: p.name,
      media: <PersonAvatar person={p} className="size-5" />,
    }));
  return [...all, ...bots, ...colleagues];
}

/** Files attached to the message being written, uploaded as soon as they're added (the Claude Code panel's field too). */
export function usePendingFiles(conversationId: string, t: { tooLarge: string; uploadFailed: string }) {
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [previews] = useState(() => new PreviewUrls());
  const uploads = useRef(new Map<string, AbortController>());
  const clearFiles = () => {
    previews.clear();
    for (const controller of uploads.current.values()) controller.abort();
    uploads.current.clear();
    setFiles([]);
  };
  useEffect(() => () => {
    previews.clear();
    for (const controller of uploads.current.values()) controller.abort();
    uploads.current.clear();
  }, [previews, conversationId]);
  const addFiles = (list: FileList | File[]) => {
    for (const file of Array.from(list).slice(0, 10)) {
      const key = crypto.randomUUID();
      const previewUrl = file.type.startsWith("image/") ? previews.create(file) : undefined;
      if (file.size > MAX_ATTACHMENT) {
        setFiles((xs) => [...xs, { key, file, previewUrl, status: "error", error: t.tooLarge }]);
        continue;
      }
      setFiles((xs) => [...xs, { key, file, previewUrl, status: "uploading" }]);
      const controller = new AbortController();
      uploads.current.set(key, controller);
      uploadAttachment(conversationId, file, controller.signal).then(
        (attachment) => setFiles((xs) => xs.map((x) => (x.key === key ? { ...x, status: "done", attachment } : x))),
        () => setFiles((xs) => xs.map((x) => (x.key === key ? { ...x, status: "error", error: t.uploadFailed } : x))),
      ).finally(() => uploads.current.delete(key));
    }
  };

  const removeFile = (key: string) => {
    const f = files.find((x) => x.key === key);
    previews.remove(f?.previewUrl);
    uploads.current.get(key)?.abort();
    uploads.current.delete(key);
    setFiles((xs) => xs.filter((x) => x.key !== key));
  };
  return { files, clearFiles, addFiles, removeFile };
}

export function Composer({ conversationId, placeholder, botTools, mentionables = noMentionables, onSend, onTyping, replyTo, onCancelReply, onStop, stopLabel, recipientId, contextChips = [], onRemoveContext, queue, ref }: Props) {
  const tr = useT(replyMessages);
  const { user } = useRouteContext({ from: "/app" });
  const [text, setText] = useDraft(`${user.id}:chat:${conversationId}`);
  const [invocations, setInvocations] = useState<Invocation[]>([]);
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  /** A video template the message starts from (« + » › Modèles). */
  const [template, setTemplate] = useState<VideoTemplate | null>(null);
  const [library, setLibrary] = useState(false);
  const templates = useVideoTemplates(botTools);
  const area = useRef<HTMLTextAreaElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const picker = useRef<AttachHandle>(null);
  const t = useT(messages);
  const { files, clearFiles, addFiles, removeFile } = usePendingFiles(conversationId, t);
  // In a group, "/" lists the skills of the group's bots.
  const slash = botTools || mentionables.length > 0;
  const { data: commands, isPending: commandsPending, isError: commandsFailed } = useQuery({ ...commandsQuery(conversationId), enabled: slash });
  const { data: routines } = useQuery({ ...routinesQuery(conversationId), enabled: botTools });

  useAutosize(area, text);

  const addInvocation = (inv: Invocation) =>
    setInvocations((xs) => (xs.length >= MAX_INVOCATIONS || xs.some((x) => invocationKey(x) === invocationKey(inv)) ? xs : [...xs, inv]));

  useImperativeHandle(ref, () => ({
    addFiles,
    addInvocation: (inv) => {
      addInvocation(inv);
      area.current?.focus();
    },
    focus: () => area.current?.focus(),
  }));

  useEffect(() => {
    if (replyTo) area.current?.focus();
  }, [replyTo]);

  // Colleagues can be mentioned everywhere; bots where they can be called (group) or reached through the bot (direct).
  const people = usePeople();
  const colored = useMemo(() => [...mentionables, ...personMentionables(people), ...(!botTools && mentionables.length > 1 ? [allMentionable] : [])], [mentionables, people, botTools]);
  const segments = useMemo(() => splitMentions(text, colored), [text, colored]);
  // The field's text becomes transparent and a colored copy is rendered underneath.
  const highlighted = segments.some((x) => typeof x !== "string");
  const mentioned = segments.flatMap((s) => (typeof s !== "string" && s.target?.kind === "person" ? [s.target.person.id] : [])).join(" ");
  const recipients = useMemo(
    () => people.filter((p) => p.id !== user.id && (p.id === recipientId || mentioned.split(" ").includes(p.id))),
    [people, user.id, recipientId, mentioned],
  );
  const token = dismissed ? null : currentToken(text, caret, slash, true);
  // The colored copy follows the field when it scrolls (past its max height), or the two texts drift apart.
  useLayoutEffect(() => {
    if (overlay.current && area.current) overlay.current.scrollTop = area.current.scrollTop;
  }, [text, highlighted]);

  const items = useMemo<SlashItem[]>(() => {
    if (!token) return [];
    if (token.trigger === "@") return mentionItems(token.query.toLowerCase(), mentionables, people, t, botTools);
    const fail = (err: unknown) => void toastError(err);
    const reset = async () => {
      if (await confirmAction({ title: t.newTitle, description: t.newBody, action: t.newAction })) sessionCommand(conversationId, "new").catch(fail);
    };
    // Hermes session commands, direct conversation only (in a group, each bot has its own session).
    const sessionCommands: SlashItem[] = botTools
      ? [
          { key: "command:new", kind: "command", name: "new", description: t.cmdNew, icon: PlusIcon, run: reset },
          { key: "command:clear", kind: "command", name: "clear", description: t.cmdClear, icon: TrashIcon, run: reset },
          { key: "command:compact", kind: "command", name: "compact", description: t.cmdCompact, icon: LayersIcon, run: () => sessionCommand(conversationId, "compact").catch(fail) },
          { key: "command:retry", kind: "command", name: "retry", description: t.cmdRetry, icon: RedoIcon, run: () => retryLast(conversationId).catch(fail) },
          { key: "command:context", kind: "command", name: "context", description: t.cmdContext, icon: ChartIcon, run: () => setContextOpen(true) },
        ]
      : [];
    const actions: SlashItem[] = [
      { key: "action:files", kind: "action", name: t.attachFiles, description: t.attachHint, icon: FilesIcon, run: () => picker.current?.open() },
      ...(botTools ? [{ key: "action:model", kind: "action" as const, name: t.chooseModel, description: t.chooseModelHint, icon: ModelsIcon, run: () => setModelOpen(true) }] : []),
      ...(botTools && user.role === "admin"
        ? [{ key: "action:admin", kind: "action" as const, name: t.agentSettings, description: t.administration, icon: SettingsIcon, run: () => openSettings("agents") }]
        : []),
    ];
    const all: SlashItem[] = [
      ...sessionCommands,
      ...(commands?.skills ?? []).flatMap((s): SlashItem[] => {
        if (!s.agentId) return [{ key: `skill:${s.name}`, kind: "skill", name: s.name, description: s.description }];
        const bot = mentionables.find((a) => a.id === s.agentId);
        if (!bot) return [];
        return [
          {
            key: invocationKey({ kind: "skill", name: s.name, agentId: bot.id }),
            kind: "skill",
            agentId: bot.id,
            name: s.name,
            description: `${bot.name} – ${s.description}`,
            media: <AgentAvatar agent={bot} className="size-5" />,
          },
        ];
      }),
      ...(commands?.mcp ?? []).map((m) => ({ key: `mcp:${m.name}`, kind: "mcp" as const, name: m.name, description: m.description })),
      ...(routines ?? []).map((r) => ({ key: `routine:${r.id}`, kind: "routine" as const, id: r.id, name: r.name, description: scheduleLabel(r) })),
      ...actions,
    ].filter((i) => !invocations.some((v) => invocationKey(v) === i.key));
    return rankByQuery(all, token.query.toLowerCase());
  }, [token?.trigger, token?.query, commands, routines, invocations, user.role, mentionables, people, t, conversationId, botTools]);

  const pick = (item: SlashItem) => {
    if (!token) return;
    if (item.kind === "agent" || item.kind === "person") {
      const mention = `@${item.name} `;
      const next = text.slice(0, token.start) + mention + text.slice(token.end);
      const at = token.start + mention.length;
      setText(next);
      setCaret(at);
      requestAnimationFrame(() => area.current?.setSelectionRange(at, at));
      return;
    }
    const next = text.slice(0, token.start) + text.slice(token.end);
    setText(next);
    setCaret(token.start);
    requestAnimationFrame(() => area.current?.setSelectionRange(token.start, token.start));
    if (item.kind === "action" || item.kind === "command") item.run?.();
    else if (item.kind === "routine") addInvocation({ kind: "routine", id: item.id!, name: item.name });
    else addInvocation({ kind: item.kind as "skill" | "mcp", name: item.name, ...(item.agentId && { agentId: item.agentId }) });
  };

  const uploading = files.some((f) => f.status === "uploading");
  const ready = files.filter((f) => f.status === "done" && f.attachment);
  const canSend = !uploading && (text.trim() !== "" || ready.length > 0 || invocations.length > 0 || !!template);

  const send = () => {
    if (!canSend) return;
    const body = text.trim();
    // Bots still mentioned in the text at send time.
    const mentions = mentionables.filter((a) => mentionPattern(a.name).test(body)).map((a) => a.id);
    onSend(
      body,
      ready.map((f) => ({ ...f.attachment!, previewUrl: f.previewUrl })),
      invocations,
      mentions,
      { templateId: template?.id },
    );
    // The pending message retained its previews synchronously in onSend.
    setText("");
    clearFiles();
    setInvocations([]);
    setTemplate(null);
  };


  return (
    <>
      <AwayNotice people={recipients} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="relative"
      >
        {token && (token.trigger === "/" || items.length > 0) && <SlashMenu
            items={items}
            active={Math.min(active, Math.max(items.length - 1, 0))}
            onHover={setActive}
            onPick={pick}
            status={token.trigger !== "/" ? undefined : commandsFailed ? "error" : slash && commandsPending ? "loading" : undefined}
          />}
        <ComposerBox>
          {queue}
          {(contextChips.length > 0 || template) && (
            <InputGroupAddon align="block-start" className="flex-wrap">
              {contextChips.map((c) => (
                <Badge key={c.key} variant="secondary" className="tabular-nums">
                  {c.icon === "clock" ? <ClockIcon /> : c.icon === "zone" ? <MaximizeIcon /> : <LayersIcon />}
                  {c.label}
                  {onRemoveContext && (
                    <InputGroupButton size="icon-xs" aria-label={t.removeMoment} onClick={() => onRemoveContext(c.key)}>
                      <CloseIcon />
                    </InputGroupButton>
                  )}
                </Badge>
              ))}
              {template && (
                <Badge variant="secondary">
                  <LayersIcon />
                  {template.name}
                  <InputGroupButton size="icon-xs" aria-label={t.remove(template.name)} onClick={() => setTemplate(null)}>
                    <CloseIcon />
                  </InputGroupButton>
                </Badge>
              )}
            </InputGroupAddon>
          )}
          {invocations.length > 0 && (
            <InputGroupAddon align="block-start" className="flex-wrap">
              {invocations.map((v) => (
                <Badge key={invocationKey(v)} variant="secondary">
                  {v.kind === "skill" ? <PackageIcon /> : v.kind === "routine" ? <ClockIcon /> : <PlugIcon />}
                  {v.name}
                  {v.kind !== "routine" && v.agentId && (
                    <span className="text-muted-foreground">{mentionables.find((a) => a.id === v.agentId)?.name}</span>
                  )}
                  <InputGroupButton size="icon-xs" aria-label={t.remove(v.name)} onClick={() => setInvocations((xs) => xs.filter((x) => x !== v))}>
                    <CloseIcon />
                  </InputGroupButton>
                </Badge>
              ))}
            </InputGroupAddon>
          )}
          {replyTo && (
            // The height is set at once (the thread follows in the same frame); only the quote fades in, so nothing bounces.
            <InputGroupAddon align="block-start" className="chat-arrive">
              <QuoteBlock
                quote={replyTo}
                actions={
                  <InputGroupButton size="icon-xs" aria-label={tr.cancelReply} onClick={onCancelReply}>
                    <CloseIcon />
                  </InputGroupButton>
                }
              />
            </InputGroupAddon>
          )}
          {files.length > 0 && (
            <InputGroupAddon align="block-start">
              <PendingFiles items={files} onRemove={removeFile} />
            </InputGroupAddon>
          )}
          <div className="relative w-full">
            {highlighted && (
              // Same box and type as the field below, so the colored copy lines up with its text.
              <div
                ref={overlay}
                aria-hidden
                className={cn("pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words text-base md:text-sm", composerField)}
              >
                <MentionText text={text} mentionables={colored} flat />
                {/* A final line break takes a line in the field: the same here, so both scroll as far. */}
                {"\u200b"}
              </div>
            )}
            <InputGroupTextarea
              autoComplete="off"
              ref={area}
              value={text}
              aria-expanded={!!token}
              aria-autocomplete="list"
              onChange={(e) => {
                if (e.target.value.length > text.length) onTyping?.();
                setText(e.target.value);
                setCaret(e.target.selectionStart);
                setActive(0);
                setDismissed(false);
              }}
              onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
              onScroll={(e) => {
                if (overlay.current) overlay.current.scrollTop = e.currentTarget.scrollTop;
              }}
              onPaste={(e) => {
                if (e.clipboardData.files.length) {
                  e.preventDefault();
                  addFiles(e.clipboardData.files);
                }
              }}
              onKeyDown={(e) => {
                if (token && items.length) {
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    const n = items.length;
                    setActive((a) => (Math.min(a, n - 1) + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
                    return;
                  }
                  if (e.key === "Enter" || e.key === "Tab") {
                    e.preventDefault();
                    pick(items[Math.min(active, items.length - 1)]!);
                    return;
                  }
                }
                if (!token && replyTo && e.key === "Escape") {
                  e.preventDefault();
                  onCancelReply?.();
                  return;
                }
                if (token && e.key === "Escape") {
                  e.preventDefault();
                  setDismissed(true);
                  return;
                }
                if (e.key === "Backspace" && text === "" && invocations.length) {
                  setInvocations((xs) => xs.slice(0, -1));
                  return;
                }
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder={placeholder}
              className={cn(composerField, highlighted && "text-transparent caret-foreground")}
            />
          </div>
          <ComposerBar
            start={
              <AttachButton
                ref={picker}
                onFiles={addFiles}
                menu={
                  botTools && templates.length ? (
                    <TemplateMenuItems
                      onPick={(x) => {
                        setTemplate(x);
                        area.current?.focus();
                      }}
                      onAll={() => setLibrary(true)}
                    />
                  ) : undefined
                }
              />
            }
            end={
              <>
                {botTools && <ModelPicker conversationId={conversationId} open={modelOpen} onOpenChange={setModelOpen} />}
                {botTools && <ContextDialog conversationId={conversationId} open={contextOpen} onOpenChange={setContextOpen} />}
                <SendButton canSend={canSend} onStop={onStop} stopLabel={stopLabel} />
              </>
            }
          />
        </ComposerBox>
      </form>
      {botTools && (
        <TemplatesDialog
          open={library}
          onOpenChange={setLibrary}
          onUse={(x) => {
            setTemplate(x);
            requestAnimationFrame(() => area.current?.focus());
          }}
        />
      )}
    </>
  );
}
