import { ArrowUpIcon, ChatQuestionIcon, CloseIcon } from "@/components/icons";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CardContent, CardFooter } from "@/components/ui/card";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Kbd } from "@/components/ui/kbd";
import { ShortcutTooltip } from "@/components/Shortcuts";
import { shortcuts, useDecisionKeys } from "@/lib/shortcuts";
import { BlockCard, BlockHeader } from "@/components/views/block";
import type { Choices } from "@/lib/api";
import { defineMessages, useT } from "@/i18n";

const messages = defineMessages({
  en: { dismiss: "Dismiss question", options: "Suggested answers", placeholder: "Or write your answer", own: "Your answer", send: "Send" },
  fr: { dismiss: "Ignorer la question", options: "Réponses proposées", placeholder: "Ou écris ta réponse", own: "Ta réponse", send: "Envoyer" },
});

/**
 * Multiple-choice question asked by the bot: one option, or a free-form answer. The options are plain
 * rows led by their key, 1 to 9 as in the code sessions; ⌘⌫ dismisses the question.
 */
export function ChoiceCard(props: { choices: Choices; onAnswer: (text: string) => void; onDismiss: () => void }) {
  const { choices, onAnswer, onDismiss } = props;
  const [custom, setCustom] = useState("");
  const t = useT(messages);

  useDecisionKeys({ reject: onDismiss, options: choices.options.map((o) => () => onAnswer(o.label)) });

  return (
    <BlockCard>
      <BlockHeader
        icon={<ChatQuestionIcon className="size-4" />}
        title={choices.question}
        description={choices.hint || undefined}
        action={
          <ShortcutTooltip label={t.dismiss} shortcut={shortcuts.reject}>
            <Button variant="ghost" size="icon-sm" aria-label={t.dismiss} onClick={onDismiss}>
              <CloseIcon />
            </Button>
          </ShortcutTooltip>
        }
      />
      <CardContent>
        {/* Plain rows (no box inside the box, no chevron), grey under the pointer, inset from the border. */}
        <ItemGroup aria-label={t.options} className="-mx-1.5 w-auto gap-0.5">
          {choices.options.map((o, i) => (
            <Item
              key={o.label}
              size="sm"
              className="px-1.5 py-2 text-left hover:bg-muted"
              render={<button type="button" aria-keyshortcuts={i < 9 ? String(i + 1) : undefined} onClick={() => onAnswer(o.label)} />}
            >
              {i < 9 && (
                <ItemMedia className="self-start pointer-coarse:hidden">
                  <Kbd>{i + 1}</Kbd>
                </ItemMedia>
              )}
              <ItemContent>
                <ItemTitle>{o.label}</ItemTitle>
                {o.description && <ItemDescription>{o.description}</ItemDescription>}
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
      </CardContent>
      <CardFooter>
        <form
          className="w-full"
          onSubmit={(e) => {
            e.preventDefault();
            const text = custom.trim();
            if (text) onAnswer(text);
          }}
        >
          <InputGroup>
            <InputGroupInput value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={t.placeholder} aria-label={t.own} />
            <InputGroupAddon align="inline-end">
              <InputGroupButton type="submit" variant="default" size="icon-xs" aria-label={t.send} aria-disabled={!custom.trim()} className="aria-disabled:opacity-50">
                <ArrowUpIcon />
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </form>
      </CardFooter>
    </BlockCard>
  );
}
