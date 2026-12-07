import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { MailIcon } from "@/components/icons";
import { ButtonKeys } from "@/components/Shortcuts";
import { shortcuts, useDecisionKeys } from "@/lib/shortcuts";
import { Button } from "@/components/ui/button";
import { CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Skeleton } from "@/components/ui/skeleton";
import { BlockCard, BlockFooter, BlockHeader, MetaList, MetaRow } from "@/components/views/block";
import { toneText } from "@/components/views/tone";
import { api, type MailRequest } from "@/lib/api";
import { cn } from "@/lib/utils";
import { defineMessages, useT } from "@/i18n";
import { common } from "@agora/core/i18n";

const messages = defineMessages({
  en: {
    title: (bot: string) => `Mail waiting for ${bot}`,
    subject: "Subject",
    noSubject: "No subject",
    attachments: (n: number): string => (n === 1 ? "Attachment" : "Attachments"),
    unverified: "The sender's address couldn't be verified: this mail may not come from them.",
    always: (sender: string) => `Always accept mail from ${sender}`,
    accept: "Accept",
    refuse: "Refuse",
    accepted: (by: string | null) => (by ? `Accepted by ${by}` : "Accepted"),
    acceptedAlways: (sender: string) => `Accepted: mail from ${sender} now arrives directly`,
    refused: (by: string | null) => (by ? `Refused by ${by}` : "Refused"),
    unreachable: "This mail is unreachable for now.",
  },
  fr: {
    title: (bot: string) => `Mail en attente pour ${bot}`,
    subject: "Objet",
    noSubject: "Sans objet",
    attachments: (n: number) => (n === 1 ? "Pièce jointe" : "Pièces jointes"),
    unverified: "L'adresse de l'expéditeur n'a pas pu être vérifiée : ce mail ne vient peut-être pas de lui.",
    always: (sender: string) => `Toujours accepter les mails de ${sender}`,
    accept: "Accepter",
    refuse: "Refuser",
    accepted: (by: string | null) => (by ? `Accepté par ${by}` : "Accepté"),
    acceptedAlways: (sender: string) => `Accepté : les mails de ${sender} arrivent désormais directement`,
    refused: (by: string | null) => (by ? `Refusé par ${by}` : "Refusé"),
    unreachable: "Ce mail est injoignable pour le moment.",
  },
});

/**
 * Figma « Discussion · mail en attente »: a mail from someone the agent doesn't know. The first person
 * who can use the agent accepts it (it then reaches the agent as theirs) or refuses it; once decided, the
 * card folds to its outcome. The same decision can be told to the agent in words.
 */
export function MailRequestCard({ id }: { id: string }) {
  const qc = useQueryClient();
  const t = useT(messages);
  const c = useT(common);
  const checkbox = useId();
  const [always, setAlways] = useState(false);
  const key = ["mail-request", id];
  const { data: req, error } = useQuery({
    queryKey: key,
    queryFn: () => api<MailRequest>(`/mail-requests/${encodeURIComponent(id)}`),
    // Someone else may decide, from their own card or by telling the agent.
    refetchInterval: (q) => (q.state.data?.status === "pending" ? 5_000 : false),
  });
  const decide = useMutation({
    mutationFn: (decision: "accept" | "refuse") =>
      api<MailRequest>(`/mail-requests/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ decision, always: decision === "accept" && always }) }),
    onSuccess: (next) => {
      qc.setQueryData(key, next);
      // Decided: it leaves the Accueil's « Attend ta décision ».
      void qc.invalidateQueries({ queryKey: ["mail-requests"] });
    },
    meta: { error: false },
  });
  useDecisionKeys({ accept: () => decide.mutate("accept"), reject: () => decide.mutate("refuse") }, req?.status === "pending" && !decide.isPending);

  if (error)
    return (
      <BlockCard>
        <CardHeader>
          <CardDescription title={error.message}>{t.unreachable}</CardDescription>
        </CardHeader>
      </BlockCard>
    );
  if (!req)
    return (
      <BlockCard>
        <CardHeader>
          <Skeleton className="h-4 w-48" />
        </CardHeader>
      </BlockCard>
    );

  if (req.status !== "pending")
    return (
      <BlockCard>
        <BlockHeader
          divider={false}
          icon={<MailIcon className={cn("size-4", req.status === "accepted" ? toneText.success : toneText.neutral)} />}
          title={req.status === "accepted" ? (req.alwaysAccepted ? t.acceptedAlways(req.sender) : t.accepted(req.decidedBy)) : t.refused(req.decidedBy)}
          titleClassName={req.status === "accepted" ? toneText.success : toneText.neutral}
        />
      </BlockCard>
    );

  const busy = decide.isPending;
  return (
    <BlockCard>
      <BlockHeader icon={<MailIcon className="size-4" />} title={t.title(req.agentName)} />
      <CardContent className="flex flex-col gap-3">
        <Item variant="muted" size="sm">
          <ItemMedia variant="icon">
            <MailIcon />
          </ItemMedia>
          <ItemContent className="min-w-0">
            <ItemTitle className="w-full truncate">{req.senderName || req.sender}</ItemTitle>
            {req.senderName && <ItemDescription className="truncate">{req.sender}</ItemDescription>}
          </ItemContent>
        </Item>
        <MetaList>
          <MetaRow label={t.subject}>{req.subject || t.noSubject}</MetaRow>
          {req.attachments.length > 0 && <MetaRow label={t.attachments(req.attachments.length)}>{req.attachments.join(", ")}</MetaRow>}
        </MetaList>
        {!req.verified && <p className={cn("text-sm", toneText.warning)}>{t.unverified}</p>}
        <Field orientation="horizontal">
          <Checkbox id={checkbox} checked={always} onCheckedChange={(on) => setAlways(on === true)} />
          <FieldLabel htmlFor={checkbox} className="font-normal">
            {t.always(req.sender)}
          </FieldLabel>
        </Field>
        {decide.error && <p className="text-sm text-destructive">{decide.error.message}</p>}
      </CardContent>
      <BlockFooter>
        <Button variant="secondary" disabled={busy} onClick={() => decide.mutate("refuse")}>
          {busy && decide.variables === "refuse" ? (
            c.inProgress
          ) : (
            <>
              {t.refuse}
              <ButtonKeys shortcut={shortcuts.reject} />
            </>
          )}
        </Button>
        <Button disabled={busy} onClick={() => decide.mutate("accept")}>
          {busy && decide.variables === "accept" ? (
            c.inProgress
          ) : (
            <>
              {t.accept}
              <ButtonKeys shortcut={shortcuts.accept} />
            </>
          )}
        </Button>
      </BlockFooter>
    </BlockCard>
  );
}
