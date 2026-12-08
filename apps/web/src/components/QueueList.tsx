import { useState } from "react";
import { MoreIcon, PencilIcon, TrashIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { InputGroupAddon } from "@/components/ui/input-group";
import { Item, ItemActions, ItemContent, ItemTitle } from "@/components/ui/item";
import { queue } from "@agora/core/i18n";
import { useT } from "@/i18n";

const messages = queue;

export type QueueItem = { id: string; text: string; files: number };

/**
 * Messages written while the agent works, at the top of the composer (inside its box): they go in
 * order once it is done. Each can be sent now (it interrupts), reworded or taken out.
 */
export function QueueList({
  items,
  onEdit,
  onSendNow,
  onRemove,
}: {
  items: QueueItem[];
  onEdit: (id: string, text: string) => Promise<unknown>;
  onSendNow: (id: string) => Promise<unknown>;
  onRemove: (id: string) => Promise<unknown>;
}) {
  const t = useT(messages);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (!items.length) return null;

  const run = (id: string, action: () => Promise<unknown>) => {
    setBusy(id);
    action().finally(() => setBusy(null));
  };
  const save = () => {
    if (!editing) return;
    const { id, text } = editing;
    setEditing(null);
    if (text.trim() && text !== items.find((i) => i.id === id)?.text) run(id, () => onEdit(id, text.trim()));
  };

  return (
    <InputGroupAddon align="block-start" className="cursor-auto flex-col items-stretch gap-0 border-b font-normal select-auto">
      <span className="px-2 text-xs text-muted-foreground">{t.title}</span>
      {items.map((item) => (
        <Item key={item.id} size="xs" className="px-2">
          <ItemContent className="min-w-0">
            {editing?.id === item.id ? (
              <Input
                autoFocus
                aria-label={t.edit}
                value={editing.text}
                onChange={(e) => setEditing({ id: item.id, text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    save();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setEditing(null);
                  }
                }}
                onBlur={save}
              />
            ) : (
              <ItemTitle className="w-full truncate font-normal">{item.text || t.files(item.files)}</ItemTitle>
            )}
          </ItemContent>
          <ItemActions className="gap-0.5">
            <Button type="button" variant="ghost" size="xs" disabled={busy === item.id} onClick={() => run(item.id, () => onSendNow(item.id))}>
              {t.sendNow}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button type="button" variant="ghost" size="icon-xs" aria-label={t.more} disabled={busy === item.id}>
                    <MoreIcon />
                  </Button>
                }
              />
              {/* Focus stays where the menu leaves it: in the field « Modifier » opens. */}
              <DropdownMenuContent align="end" finalFocus={false}>
                <DropdownMenuItem onClick={() => setEditing({ id: item.id, text: item.text })}>
                  <PencilIcon />
                  {t.edit}
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onClick={() => run(item.id, () => onRemove(item.id))}>
                  <TrashIcon />
                  {t.remove}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </ItemActions>
        </Item>
      ))}
    </InputGroupAddon>
  );
}
