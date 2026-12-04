import { RequiredMark } from "@/components/FormLabel";
import { ChatQuestionIcon, CloseIcon } from "@/components/icons";
import { type ReactNode, useState } from "react";
import { CardContent } from "@/components/ui/card";
import { BlockCard, BlockFooter, BlockHeader } from "@/components/views/block";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet, FieldTitle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import type { Questions } from "@/lib/api";
import { defineMessages, useT } from "@/i18n";
import { contentKeys } from "@/lib/utils";
import { Kbd } from "@/components/ui/kbd";
import { ButtonKeys } from "@/components/Shortcuts";
import { shortcuts, useDecisionKeys } from "@/lib/shortcuts";

const messages = defineMessages({
  en: {
    title: "A few questions",
    dismiss: "Dismiss questions",
    other: "Other answer",
    otherLabel: (label: string) => `${label}: other answer`,
    required: "Answer required.",
    submit: "Send answers",
    placeholder: "Your answer",
  },
  fr: {
    title: "Quelques questions",
    dismiss: "Ignorer les questions",
    other: "Autre réponse",
    otherLabel: (label: string) => `${label} : autre réponse`,
    required: "Réponse attendue.",
    submit: "Envoyer les réponses",
    placeholder: "Ta réponse",
  },
});

type Answer = { picked: string[]; other: string };

/** Bot form: several questions, answers sent back in a single message. */
export function QuestionsCard(props: { questions: Questions; onAnswer: (text: string) => void; onDismiss: () => void }) {
  const { questions, onAnswer, onDismiss } = props;
  const [answers, setAnswers] = useState<Answer[]>(() => questions.questions.map(() => ({ picked: [], other: "" })));
  const [tried, setTried] = useState(false);
  const t = useT(messages);

  const set = (i: number, fn: (a: Answer) => Answer) => setAnswers((as) => as.map((a, j) => (j === i ? fn(a) : a)));
  const valueOf = (a: Answer) => [...a.picked, a.other.trim()].filter(Boolean);
  const missing = questions.questions.map((q, i) => q.required && !valueOf(answers[i]!).length);

  const submit = () => {
    setTried(true);
    if (missing.some(Boolean)) return;
    const lines = questions.questions
      .map((q, i) => {
        const v = valueOf(answers[i]!);
        return v.length ? `**${q.label}**\n${v.join(", ")}` : null;
      })
      .filter(Boolean);
    onAnswer(lines.join("\n\n"));
  };
  // ⌘↵ sends the answers, ⌘⌫ dismisses the questions.
  useDecisionKeys({ accept: submit, reject: onDismiss });

  return (
    <form
      className="w-full max-w-xl"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <BlockCard className="max-w-full">
        <BlockHeader
          icon={<ChatQuestionIcon className="size-4" />}
          title={questions.title ?? t.title}
          action={
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t.dismiss} onClick={onDismiss}>
              <CloseIcon />
            </Button>
          }
        />

        <CardContent>
          <FieldGroup>
            {contentKeys(questions.questions, (q) => q.label).map(([key, q], i) => {
              const a = answers[i]!;
              const picked = new Set(a.picked);
              const id = `q${i}`;
              const invalid = tried && missing[i];
              const other = (
                <Input
                  value={a.other}
                  onChange={(e) => set(i, (x) => ({ ...x, other: e.target.value }))}
                  placeholder={t.other}
                  aria-label={t.otherLabel(q.label)}
                />
              );
              return (
                <FieldSet key={key} data-invalid={invalid || undefined}>
                  <FieldLegend variant="label">
                    {q.label}
                    {q.required && <RequiredMark className="ml-1" />}
                  </FieldLegend>
                  {q.hint && <FieldDescription>{q.hint}</FieldDescription>}

                  {q.type === "single" && (
                    <RadioGroup
                      value={a.picked[0] ?? ""}
                      onValueChange={(v) => set(i, (x) => ({ ...x, picked: v ? [String(v)] : [] }))}
                    >
                      {q.options.map((o, k) => (
                        <ChoiceOption key={o.label} id={`${id}-${k}`} label={o.label} description={o.description}>
                          <RadioGroupItem value={o.label} id={`${id}-${k}`} />
                        </ChoiceOption>
                      ))}
                      {other}
                    </RadioGroup>
                  )}

                  {q.type === "multi" && (
                    <div className="flex flex-col gap-3">
                      {q.options.map((o, k) => (
                        <ChoiceOption key={o.label} id={`${id}-${k}`} label={o.label} description={o.description}>
                          <Checkbox
                            id={`${id}-${k}`}
                            checked={picked.has(o.label)}
                            onCheckedChange={(on) =>
                              set(i, (x) => ({ ...x, picked: on ? [...x.picked, o.label] : x.picked.filter((p) => p !== o.label) }))
                            }
                          />
                        </ChoiceOption>
                      ))}
                      {other}
                    </div>
                  )}

                  {q.type === "text" && (
                    <Textarea
                      value={a.other}
                      onChange={(e) => set(i, (x) => ({ ...x, other: e.target.value }))}
                      aria-label={q.label}
                      aria-invalid={invalid || undefined}
                      placeholder={t.placeholder}
                      rows={2}
                    />
                  )}
                  {invalid && <FieldError>{t.required}</FieldError>}
                </FieldSet>
              );
            })}
          </FieldGroup>
        </CardContent>

        <BlockFooter>
          <Button type="button" variant="secondary" onClick={onDismiss}>
            {t.dismiss}
            <ButtonKeys shortcut={shortcuts.reject} />
          </Button>
          <Button type="submit">
            {t.submit}
            <ButtonKeys shortcut={shortcuts.accept} />
          </Button>
        </BlockFooter>
      </BlockCard>
    </form>
  );
}

/** One answer, a shadcn choice card: the whole bordered row is the label of its control. */
/** An option row; `shortcut`, the key that picks it, before its control. */
export function ChoiceOption({ id, label, description, shortcut, children }: { id: string; label: string; description?: string; shortcut?: string; children: ReactNode }) {
  return (
    <FieldLabel htmlFor={id}>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldTitle>{label}</FieldTitle>
          {description && <FieldDescription>{description}</FieldDescription>}
        </FieldContent>
        {shortcut && <Kbd className="pointer-coarse:hidden">{shortcut}</Kbd>}
        {children}
      </Field>
    </FieldLabel>
  );
}
