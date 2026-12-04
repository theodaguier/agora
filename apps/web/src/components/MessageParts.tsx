import { simple } from "@agora/core/i18n";
import { BrainIcon, PackageIcon, ClockIcon, CopyIcon, DownloadIcon, MoreIcon, ForwardIcon, PinIcon, PinOffIcon, PlugIcon, ReplyIcon, TrashIcon } from "@/components/icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { removeMessage } from "@agora/core";
import type { ComponentType, ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuGroup, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { defineMessages, useT } from "@/i18n";
import { attachmentUrl, deleteMessage, invocationKey, type Attachment, type Invocation, type Message, type ReplyTo } from "@/lib/api";
import { confirmAction } from "@/lib/confirm";
import { messagesQuery } from "@/lib/queries";
import { addressedAccent, type Mentionable } from "@/lib/mentions";
import { cn } from "@/lib/utils";
import { BubbleAttachments, SentAttachments } from "./Attachments";
import { isImage, isVideo } from "../lib/files";
import { copyText } from "@/lib/feedback";
import { FlatText, UserBubble } from "./Bubbles";
import { MessageText } from "./MessageText";

const messages = defineMessages({
  en: {
    actions: "Message actions",
    reply: "Reply",
    forward: "Forward",
    pin: "Pin",
    unpin: "Unpin",
    copy: "Copy text",
    delete: "Delete",
    deleteTitle: "Delete this message?",
    deleteBody: "It will disappear for everyone in the conversation, along with its files. This can't be undone.",
    deleted: "Message deleted",
    download: (n: number) => (n > 1 ? `Download ${n} files` : "Download"),
    forwardedFrom: (name: string) => `Forwarded from ${name}`,
    photo: "Photo",
  },
  fr: {
    actions: "Actions du message",
    reply: "Répondre",
    forward: "Transférer",
    pin: "Épingler",
    unpin: "Désépingler",
    copy: "Copier le texte",
    delete: "Supprimer",
    deleteTitle: "Supprimer ce message ?",
    deleteBody: "Il disparaîtra pour tous les membres de la conversation, avec ses fichiers. Cette action est irréversible.",
    deleted: "Message supprimé",
    download: (n: number) => (n > 1 ? `Télécharger les ${n} fichiers` : "Télécharger"),
    forwardedFrom: (name: string) => `Transféré de ${name}`,
    photo: "Photo",
  },
});

/** The message being answered: in the bubble that answers it, and above the composer. */
export function QuoteBlock({
  quote,
  onClick,
  actions,
  className,
}: {
  quote: ReplyTo;
  onClick?: () => void;
  actions?: ReactNode;
  className?: string;
}) {
  const t = useT(messages);
  const image = quote.attachment && isImage(quote.attachment.mime) ? quote.attachment : null;
  const label = quote.text || (image ? t.photo : (quote.attachment?.name ?? ""));
  return (
    <Item
      variant="muted"
      size="xs"
      render={onClick ? <button type="button" onClick={onClick} /> : undefined}
      className={cn("w-full text-left", className)}
    >
      <ItemContent className="min-w-0">
        <ItemTitle className="w-full truncate">{quote.authorName}</ItemTitle>
        <ItemDescription className="line-clamp-1">{label}</ItemDescription>
      </ItemContent>
      {image && (
        <ItemMedia variant="image">
          <img src={attachmentUrl(image.id)} alt="" />
        </ItemMedia>
      )}
      {actions}
    </Item>
  );
}

/**
 * An employee's message. Ours: text, files, reply and forward context in one bubble of the bot's
 * colour. Someone else's (Figma « Groupe et membres »): flat in their column, `lead` (name, time)
 * at the start of its first line, the files under it. Files sent without text stay bare.
 */
export function ChatMessage(props: {
  mine: boolean;
  lead?: ReactNode;
  text: string;
  attachments?: (Attachment & { previewUrl?: string })[];
  invocations?: Invocation[];
  replyTo?: ReplyTo;
  forwarded?: { authorName: string };
  mentionables: Mentionable[];
  onQuote?: (id: string) => void;
  /** More chips beside the invocations (a moment of a video, a template). */
  chips?: ReactNode;
}) {
  const { mine, lead, text, attachments = [], invocations = [], replyTo, forwarded, mentionables, onQuote, chips } = props;
  const t = useT(messages);
  if (!mine)
    return (
      <div className="flex min-w-0 flex-col gap-2">
        {forwarded && <p className="text-xs text-muted-foreground">{t.forwardedFrom(forwarded.authorName)}</p>}
        {replyTo && <QuoteBlock quote={replyTo} onClick={onQuote && (() => onQuote(replyTo.id))} />}
        {text ? <FlatText plain text={text} mentionables={mentionables} lead={lead} /> : lead && <p className="text-sm">{lead}</p>}
        {attachments.length > 0 && <SentAttachments items={attachments} align="start" />}
      </div>
    );
  const framed = !!(text || replyTo || forwarded);
  const rich = !!(attachments.length || replyTo || forwarded);
  return (
    <div
      className={cn("flex min-w-0 flex-col gap-1.5", mine ? "items-end" : "items-start", attachments.length > 0 && "mt-1")}
      style={mine ? addressedAccent(text, mentionables) : undefined}
    >
      {(invocations.length > 0 || chips) && (
        <div className="flex flex-wrap justify-end gap-1.5">
          {chips}
          {invocations.map((v) => (
            <Badge key={invocationKey(v)} variant="outline">
              {v.kind === "skill" ? <PackageIcon /> : v.kind === "routine" ? <ClockIcon /> : <PlugIcon />}
              {v.name}
            </Badge>
          ))}
        </div>
      )}
      {!framed && attachments.length > 0 && <SentAttachments items={attachments} align={mine ? "end" : "start"} />}
      {framed && !rich && <UserBubble text={text} mentionables={mentionables} className="max-w-full" />}
      {framed && rich && (
        <div
          className={cn(
            "flex w-fit min-w-0 max-w-full flex-col gap-1 overflow-hidden rounded-2xl p-1",
            mine ? "bubble-mine bg-accent text-foreground" : "bg-muted",
            attachments.some((a) => isImage(a.mime) || isVideo(a.mime)) ? "w-80" : "max-w-sm",
            replyTo && "min-w-56",
          )}
        >
          {forwarded && <p className="px-2 pt-1 text-xs text-muted-foreground">{t.forwardedFrom(forwarded.authorName)}</p>}
          {replyTo && (
            <QuoteBlock
              quote={replyTo}
              onClick={onQuote && (() => onQuote(replyTo.id))}
            />
          )}
          {attachments.length > 0 && <BubbleAttachments items={attachments} />}
          {text && (
            <MessageText plain text={text} mentionables={mentionables} className="min-w-0 break-words px-2 pb-1 text-sm" />
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Downloads each file, as a click on its link would. One after the other: links clicked in the same
 * instant cancel each other in Chrome, and only the first file came down.
 */
function downloadAll(files: Attachment[]) {
  files.forEach((f, i) => {
    setTimeout(() => {
      const a = document.createElement("a");
      a.href = attachmentUrl(f.id, true);
      a.download = f.name;
      a.click();
    }, i * 400);
  });
}

type MenuParts = {
  Group: ComponentType<{ children: ReactNode }>;
  Item: ComponentType<{ onClick?: () => void; variant?: "default" | "destructive"; children: ReactNode }>;
  Separator: ComponentType;
};

const dropdownParts: MenuParts = { Group: DropdownMenuGroup, Item: DropdownMenuItem, Separator: DropdownMenuSeparator };
const contextParts: MenuParts = { Group: ContextMenuGroup, Item: ContextMenuItem, Separator: ContextMenuSeparator };

/** Deletes a message for everyone, once confirmed; it leaves the thread without waiting for the stream. */
export function useDeleteMessage(conversationId: string) {
  const t = useT(messages);
  const qc = useQueryClient();
  const remove = useMutation({
    mutationFn: (id: string) => deleteMessage(conversationId, id),
    onSuccess: (_, id) => qc.setQueryData<Message[]>(messagesQuery(conversationId).queryKey, (old) => old && removeMessage(old, id)),
  });
  return async (id: string) => {
    if (await confirmAction({ title: t.deleteTitle, description: t.deleteBody, action: t.delete })) remove.mutate(id);
  };
}

/** Our message while it is being sent: laid out exactly like its MessageRow, so the swap doesn't move it. */
export function PendingRow({ failed, children }: { failed?: boolean; children: ReactNode }) {
  return (
    <div className="-mx-2 flex justify-end px-2">
      <div className="flex min-w-0 max-w-4/5 flex-row-reverse items-center gap-1">
        <div className={cn("min-w-0", !failed && "chat-pending")}>{children}</div>
        {/* The place of the "…" button. */}
        <span aria-hidden className="size-7 shrink-0" />
      </div>
    </div>
  );
}

/**
 * A message line: its bubble, and its actions (reply, forward, pin, copy, download, delete),
 * from the "…" button shown on hover or from a right click.
 */
export function MessageRow(props: {
  id: string;
  className?: string;
  mine?: boolean;
  wide?: boolean;
  highlighted?: boolean;
  text?: string;
  attachments?: Attachment[];
  onReply: () => void;
  onForward: () => void;
  /** The message itself is pinned (the menu then offers to unpin it). */
  pinned?: boolean;
  onTogglePin?: () => void;
  /** Deletes it for everyone: offered on your own messages and on the bots'. */
  onDelete?: () => void;
  /** "Save to the second brain": the message and its files go to the shared wiki's sources. */
  onRemember?: () => void;
  /** Came in while the conversation was open: rises into place. */
  arriving?: boolean;
  children: ReactNode;
}) {
  const t = useT(messages);
  const ts = useT(simple);
  const files = props.attachments ?? [];
  const items = ({ Group, Item, Separator }: MenuParts) => (
    <>
      <Group>
        <Item onClick={props.onReply}>
          <ReplyIcon /> {t.reply}
        </Item>
        <Item onClick={props.onForward}>
          <ForwardIcon /> {t.forward}
        </Item>
        {props.onTogglePin && (
          <Item onClick={props.onTogglePin}>
            {props.pinned ? <PinOffIcon /> : <PinIcon />} {props.pinned ? t.unpin : t.pin}
          </Item>
        )}
      </Group>
      {(props.text || files.length > 0 || props.onRemember) && <Separator />}
      <Group>
        {props.text && (
          <Item onClick={() => copyText(props.text!)}>
            <CopyIcon /> {t.copy}
          </Item>
        )}
        {files.length > 0 && (
          <Item onClick={() => downloadAll(files)}>
            <DownloadIcon /> {t.download(files.length)}
          </Item>
        )}
        {props.onRemember && (
          <Item onClick={props.onRemember}>
            <BrainIcon /> {ts.remember}
          </Item>
        )}
      </Group>
      {props.onDelete && (
        <>
          <Separator />
          <Group>
            <Item variant="destructive" onClick={props.onDelete}>
              <TrashIcon /> {t.delete}
            </Item>
          </Group>
        </>
      )}
    </>
  );

  return (
    <ContextMenu>
      <ContextMenuTrigger
        id={`msg-${props.id}`}
        className={cn(
          "group/msg -mx-2 flex scroll-my-24 select-text px-2",
          props.className,
          props.mine ? "justify-end" : "justify-start",
        )}
      >
        <div
          className={cn(
            "flex min-w-0 items-center gap-1",
            props.arriving && "chat-arrive",
            props.mine && "flex-row-reverse",
            props.wide ? "w-full items-start" : "max-w-4/5",
          )}
        >
          {/* A message jumped to is outlined itself, never the whole width of the thread. */}
          <div className={cn("min-w-0 rounded-2xl ring-0 ring-ring/50 transition-shadow duration-700", props.wide && "flex-1", props.highlighted && "ring-3 duration-150")}>{props.children}</div>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t.actions}
                  className="shrink-0 opacity-0 group-hover/msg:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100 pointer-coarse:opacity-100"
                />
              }
            >
              <MoreIcon />
            </DropdownMenuTrigger>
            {/* Opens over the message, never past the window: the button sits at the message's outer end. */}
            <DropdownMenuContent align={props.mine ? "start" : "end"} className="w-56">
              {items(dropdownParts)}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56">{items(contextParts)}</ContextMenuContent>
    </ContextMenu>
  );
}
