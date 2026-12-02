import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BotIcon, CloseIcon, PlusIcon } from "@/components/icons";
import { useState } from "react";
import { AgentAvatar } from "@/components/AgentAvatar";
import { type AvatarShape } from "@/lib/agent-avatar";
import { Button } from "@/components/ui/button";
import { PaneBody, PaneHeader, paneRow, RowText, TwoPane } from "@/components/TwoPane";
import { SettingsPage, useSettingsSelection } from "@/components/settings/parts";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api, type AdminAgent } from "@/lib/api";
import { adminAgentsQuery, agentsQuery } from "@/lib/queries";
import { AgentDetail } from "./AgentDetail";
import { AvatarPicker } from "./AvatarPicker";
import { leastUsedAgentColor } from "@agora/core";
import { common } from "@agora/core/i18n";
import { defineMessages, useT } from "@/i18n";
import { ErrorText, LoadFailed, Loading } from "./ui";

const messages = defineMessages({
  en: {
    title: "Agents",
    text: "Each agent is a Hermes profile with its own model, tools and skills.",
    newAgent: "New agent",
    agentName: "Agent name",
    profile: "Hermes profile",
    profilePattern: "lowercase letters, digits and hyphens",
    profilePlaceholder: "hermes-profile",
    profileHelp: "The Hermes profile is created from the default profile (model, tools, skills), then editable here.",
    creating: "Creating the Hermes profile…",
    created: (name: string) => `${name} created.`,
    create: "Create agent",
    emptyTitle: "No agents yet",
    emptyText: "Create a first agent so employees can talk to it.",
  },
  fr: {
    title: "Agents",
    text: "Chaque agent est un profil Hermes : son modèle, ses outils et ses skills lui sont propres.",
    newAgent: "Nouvel agent",
    agentName: "Nom de l'agent",
    profile: "Profil Hermes",
    profilePattern: "minuscules, chiffres et tirets",
    profilePlaceholder: "profil-hermes",
    profileHelp: "Le profil Hermes est créé à partir du profil par défaut (modèle, outils, skills), puis modifiable ici.",
    creating: "Création du profil Hermes…",
    created: (name: string) => `${name} créé.`,
    create: "Créer l'agent",
    emptyTitle: "Aucun agent pour l'instant",
    emptyText: "Crée un premier agent pour que les salariés puissent lui parler.",
  },
});

/**
 * Figma « Agora v3 · réglages », list pages: the agents on the left (« + » to create one), the
 * selected agent's settings on the right.
 */
export function Agents() {
  const t = useT(messages);
  const { data, isPending, error, refetch } = useQuery(adminAgentsQuery);
  const agents = data ?? [];
  // `?open=`: the agent's id, or `new` to create one; the first agent until another is picked.
  const { open, selected, select } = useSettingsSelection(agents[0]?.id);
  const creating = selected === "new";
  const current = agents.find((a) => a.id === selected);

  const list = (
    <>
      <PaneHeader
        title={t.title}
        count={data ? agents.length : undefined}
        action={
          <Button variant="secondary" size="icon-sm" aria-label={t.newAgent} title={t.newAgent} aria-pressed={creating} onClick={() => select("new")}>
            <PlusIcon />
          </Button>
        }
      />
      <PaneBody>
        {isPending ? (
          <Loading />
        ) : (
          <div role="list" className="flex flex-col gap-px">
            {agents.map((a) => (
              <button
                key={a.id}
                type="button"
                role="listitem"
                aria-current={current?.id === a.id || undefined}
                className={paneRow(!creating && current?.id === a.id)}
                onClick={() => select(a.id)}
              >
                <AgentAvatar agent={{ id: a.id, avatar: { shape: a.avatarShape, color: a.avatarColor } }} className="size-6" />
                <RowText title={a.name} />
              </button>
            ))}
          </div>
        )}
      </PaneBody>
    </>
  );

  const detail = creating ? (
    <SettingsPage>
      <CreateAgent onClose={() => select(undefined)} onCreated={(id) => select(id)} />
    </SettingsPage>
  ) : current ? (
    <AgentDetail key={current.id} agent={current} />
  ) : isPending ? null : !data ? (
    <SettingsPage>
      <LoadFailed error={error} onRetry={() => void refetch()} />
    </SettingsPage>
  ) : !agents.length ? (
    <SettingsPage>
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BotIcon />
          </EmptyMedia>
          <EmptyTitle>{t.emptyTitle}</EmptyTitle>
          <EmptyDescription>{t.emptyText}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => select("new")}>{t.newAgent}</Button>
        </EmptyContent>
      </Empty>
    </SettingsPage>
  ) : null;

  return (
    <TwoPane list={list} detailOpen={!!open || (!isPending && !agents.length)} onBack={() => select(undefined)}>
      {detail}
    </TwoPane>
  );
}

function CreateAgent({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const t = useT(messages);
  const c = useT(common);
  const qc = useQueryClient();
  const [shape, setShape] = useState<AvatarShape>("bean");
  const { data: agents = [] } = useQuery(adminAgentsQuery);
  const [color, setColor] = useState<string>(() => leastUsedAgentColor(agents.map((a) => a.avatarColor)));
  const create = useMutation({
    mutationFn: (body: Omit<AdminAgent, "id">) => api<{ id?: string }>("/admin/agents", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: (created) => {
      if (created?.id) onCreated(created.id);
      else onClose();
      qc.invalidateQueries({ queryKey: adminAgentsQuery.queryKey });
      qc.invalidateQueries({ queryKey: agentsQuery.queryKey });
    },
    meta: { loading: t.creating, error: false },
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        create.mutate({
          name: String(f.get("name")),
          hermesProfile: String(f.get("profile")),
          avatarShape: shape,
          avatarColor: color,
        });
      }}
    >
      <Card>
        <CardHeader>
          <CardTitle>{t.newAgent}</CardTitle>
          <CardDescription>{t.profileHelp}</CardDescription>
          <CardAction>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={c.close} onClick={onClose}>
              <CloseIcon />
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="flex items-center gap-3">
              <AgentAvatar agent={{ avatar: { shape, color } }} className="size-12" />
              <Field>
                <FieldLabel htmlFor="new-agent-name" className="sr-only">{t.agentName}</FieldLabel>
                <Input id="new-agent-name" name="name" required placeholder={t.agentName} />
              </Field>
              <Field>
                <FieldLabel htmlFor="new-agent-profile" className="sr-only">{t.profile}</FieldLabel>
                <Input
                  id="new-agent-profile"
                  name="profile"
                  required
                  pattern="[a-z0-9][a-z0-9\-]{0,39}"
                  title={t.profilePattern}
                  placeholder={t.profilePlaceholder}
                />
              </Field>
            </div>
            <AvatarPicker shape={shape} color={color} onShapeChange={setShape} onColorChange={setColor} />
            <ErrorText error={create.error} />
          </FieldGroup>
        </CardContent>
        <CardFooter className="justify-end">
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? t.creating : t.create}
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}
