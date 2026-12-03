import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BotIcon, PlusIcon } from "@/components/icons";
import { useState } from "react";
import { AgentAvatar } from "@/components/AgentAvatar";
import { type AvatarShape } from "@/lib/agent-avatar";
import { Button } from "@/components/ui/button";
import { PaneBody, PaneHeader, paneRow, RowText, TwoPane } from "@/components/TwoPane";
import { SettingsCard, SettingsField, SettingsPage, SettingsSection, useSettingsSelection } from "@/components/settings/parts";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { api, type AdminAgent } from "@/lib/api";
import { adminAgentsQuery, adminUsersQuery, agentsQuery } from "@/lib/queries";
import { AgentDetail } from "./AgentDetail";
import { ColorRow, ShapeRow } from "./AvatarPicker";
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
    profile: "Profile id",
    profilePattern: "lowercase letters, digits and hyphens",
    profilePlaceholder: "new-agent",
    profileHelp: "Created from the default profile (model, tools, skills), editable afterwards.",
    profileNote: "Lowercase letters, digits and hyphens. Fixed when the agent is created.",
    identity: "Identity",
    profileSection: "Profile",
    creating: "Creating the agent…",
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
    profile: "Identifiant du profil",
    profilePattern: "minuscules, chiffres et tirets",
    profilePlaceholder: "nouvel-agent",
    profileHelp: "Créé à partir du profil par défaut (modèle, outils, skills), modifiable ensuite.",
    profileNote: "Lettres minuscules, chiffres et tirets. Fixé à la création de l'agent.",
    identity: "Identité",
    profileSection: "Profil",
    creating: "Création de l'agent…",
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

/**
 * Figma « Réglages · Agents · Nouvel agent »: an empty agent page, its name typed in the head, shape and
 * colour as menus (the least used colour first), the profile id fixed at creation.
 */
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
      // Its creator now has access to it (the Members page lists who has).
      qc.invalidateQueries({ queryKey: adminUsersQuery.queryKey });
    },
    meta: { loading: t.creating, error: false },
  });

  return (
    <form
      className="flex flex-col gap-8"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        create.mutate({
          name: String(f.get("name")).trim(),
          hermesProfile: String(f.get("profile")),
          avatarShape: shape,
          avatarColor: color,
        });
      }}
    >
      <header className="flex items-center gap-4">
        <AgentAvatar agent={{ avatar: { shape, color } }} className="size-14" lively />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <input
            name="name"
            required
            maxLength={60}
            autoFocus
            aria-label={t.agentName}
            placeholder={t.agentName}
            className="min-w-0 bg-transparent text-title font-semibold outline-none placeholder:text-muted-foreground"
          />
          <p className="text-ui text-muted-foreground">{t.profileHelp}</p>
        </div>
      </header>
      <SettingsSection title={t.identity}>
        <SettingsCard>
          <ShapeRow shape={shape} color={color} onChange={setShape} />
          <ColorRow shape={shape} color={color} onChange={setColor} />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t.profileSection}>
        <SettingsCard>
          <SettingsField
            label={t.profile}
            id="new-agent-profile"
            name="profile"
            align="end"
            required
            autoCapitalize="none"
            spellCheck={false}
            pattern="[a-z0-9][a-z0-9\-]{0,39}"
            title={t.profilePattern}
            placeholder={t.profilePlaceholder}
          />
        </SettingsCard>
        <p className="px-1 text-xs text-muted-foreground">{t.profileNote}</p>
      </SettingsSection>
      <ErrorText error={create.error} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>
          {c.cancel}
        </Button>
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? t.creating : t.create}
        </Button>
      </div>
    </form>
  );
}
