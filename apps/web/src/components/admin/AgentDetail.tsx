import { confirmAction } from "@/lib/confirm";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { IntegrationIcon, TrashIcon } from "@/components/icons";
import { useState, type ReactNode } from "react";
import { AgentAvatar } from "@/components/AgentAvatar";
import { IdentityHeader, SettingsCard, SettingsItem, SettingsPage, SettingsSection } from "@/components/settings/parts";
import { Button } from "@/components/ui/button";
import { ListCard, ListCardHeader, ListCardRows } from "@/components/list-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { guessIntegrationType, type IntegrationType } from "@agora/core";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { api, type AdminAgent, type BotWebhook, type ModelOptions, type Skill, type Toolset } from "@/lib/api";
import { useAgentMark } from "@/lib/agent-marks";
import { shapeMessages } from "./AvatarPicker";
import { AgentProfile } from "./AgentProfile";
import { AgentMemory, AgentSoul } from "./AgentSoul";
import { AgentWebhooks } from "./AgentWebhooks";
import { AgentMcpCredentials, type AgentMcp } from "./AgentMcpCredentials";
import { toast } from "sonner";
import { common, connectors } from "@agora/core/i18n";
import { defineMessages, useT } from "@/i18n";
import { adminAgentsQuery, agentMarksQuery, agentsQuery, agentSkillsQuery } from "@/lib/queries";
import { LoadError, Loading, useAction } from "./ui";

const messages = defineMessages<{
  tabs: Record<Tab, string>;
  agents: string;
  modelIntro: string;
  modelList: string;
  defaultModel: string;
  reasoning: string;
  toolsIntro: string;
  needsConfig: string;
  riskyNote: string;
  riskyTitle: (tool: string) => string;
  riskyBody: string;
  riskyAction: string;
  mcpTitle: string;
  mcpDefault: string;
  mcpIntro: string;
  mcpEmpty: string;
  mcpInstanceOff: string;
  modelsEmpty: string;
  toolsEmpty: string;
  skillsEmpty: string;
  skillsNoMatch: string;
  uninstalling: string;
  skillsTitle: string;
  skillsHint: string;
  filterSkills: string;
  filter: string;
  uninstall: (name: string) => string;
  uninstallTitle: (name: string) => string;
  uninstallBody: string;
  uninstallAction: string;
  uninstalled: (name: string) => string;
  uninstallFailed: (name: string) => string;
}>({
  en: {
    tabs: { Profil: "Profile", Personnalité: "Personality", Modèle: "Model", Outils: "Tools", Skills: "Skills", Déclencheurs: "Triggers", Mémoire: "Memory" },
    agents: "Agents",
    modelIntro: "Default model for conversations with this agent. Each employee can pick another one for their thread.",
    modelList: "List provided by Hermes for the provider",
    defaultModel: "Default model",
    reasoning: "reasoning",
    toolsIntro: "Tools the agent can use in the app. Applied from the next message.",
    needsConfig: "Needs configuring in Hermes.",
    riskyNote: "Gives access to the server.",
    riskyTitle: (tool) => `Turn on "${tool}" for this agent?`,
    riskyBody:
      "This tool gives the agent, and anyone who writes to it, direct access to the server: commands, files, the other agents' keys. Text planted in a web page or an attached file is enough to hijack it. Only turn it on for an agent reserved for people you trust.",
    riskyAction: "Turn on anyway",
    mcpTitle: "MCP servers",
    mcpDefault: "The default profile uses all of the instance's active MCP servers (MCP tab).",
    mcpIntro: "The instance's MCP servers this agent can use. Applied from the next message.",
    mcpEmpty: "No MCP servers installed (MCP tab).",
    mcpInstanceOff: "Turned off for the whole instance.",
    modelsEmpty: "Hermes lists no models for this provider yet.",
    toolsEmpty: "No tools available for this agent.",
    skillsEmpty: "No skills yet. Add some from the Marketplace.",
    skillsNoMatch: "No skills match this filter.",
    uninstalling: "Uninstalling in Hermes…",
    skillsTitle: "Agent skills",
    skillsHint: "Add more from the Marketplace.",
    filterSkills: "Filter skills",
    filter: "Filter",
    uninstall: (name) => `Uninstall ${name}`,
    uninstallTitle: (name) => `Uninstall the "${name}" skill?`,
    uninstallBody: "The bot will no longer be able to use it. You can install it again from the marketplace.",
    uninstallAction: "Uninstall",
    uninstalled: (name) => `"${name}" uninstalled.`,
    uninstallFailed: (name) => `Couldn't uninstall "${name}".`,
  },
  fr: {
    tabs: { Profil: "Profil", Personnalité: "Personnalité", Modèle: "Modèle", Outils: "Outils", Skills: "Skills", Déclencheurs: "Déclencheurs", Mémoire: "Mémoire" },
    agents: "Agents",
    modelIntro: "Modèle utilisé par défaut dans les conversations avec cet agent. Chaque salarié peut en choisir un autre pour son fil.",
    modelList: "Liste fournie par Hermes pour le fournisseur",
    defaultModel: "Modèle par défaut",
    reasoning: "raisonnement",
    toolsIntro: "Outils que l'agent peut utiliser dans l'app. Pris en compte dès le message suivant.",
    needsConfig: "Configuration requise côté Hermes.",
    riskyNote: "Donne accès au serveur.",
    riskyTitle: (tool) => `Activer « ${tool} » pour cet agent ?`,
    riskyBody:
      "Cet outil donne à l'agent, et à toute personne qui lui écrit, un accès direct au serveur : commandes, fichiers, clés des autres agents. Un texte piégé dans une page web ou un fichier joint suffit à le détourner. À n'activer que pour un agent réservé à des personnes de confiance.",
    riskyAction: "Activer quand même",
    mcpTitle: "Serveurs MCP",
    mcpDefault: "Le profil par défaut utilise tous les serveurs MCP actifs de l'instance (onglet MCP).",
    mcpIntro: "Serveurs MCP de l'instance que cet agent peut utiliser. Pris en compte dès le message suivant.",
    mcpEmpty: "Aucun serveur MCP installé (onglet MCP).",
    mcpInstanceOff: "Coupé pour toute l'instance.",
    modelsEmpty: "Hermes ne liste encore aucun modèle pour ce fournisseur.",
    toolsEmpty: "Aucun outil disponible pour cet agent.",
    skillsEmpty: "Aucune skill pour l'instant. Ajoute-en depuis le Marketplace.",
    skillsNoMatch: "Aucune skill ne correspond à ce filtre.",
    uninstalling: "Désinstallation en cours dans Hermes…",
    skillsTitle: "Skills de l'agent",
    skillsHint: "Ajoute-en depuis le Marketplace.",
    filterSkills: "Filtrer les skills",
    filter: "Filtrer",
    uninstall: (name) => `Désinstaller ${name}`,
    uninstallTitle: (name) => `Désinstaller la compétence « ${name} » ?`,
    uninstallBody: "Le bot ne pourra plus s'en servir. Tu pourras la réinstaller depuis la marketplace.",
    uninstallAction: "Désinstaller",
    uninstalled: (name) => `« ${name} » désinstallée.`,
    uninstallFailed: (name) => `Impossible de désinstaller « ${name} ».`,
  },
});

const pageMessages = defineMessages({
  en: {
    back: (name: string) => `Back to ${name}`,
    identity: "Identity",
    name: "Name",
    shape: "Shape",
    color: "Color",
    personality: "Personality",
    role: "Role",
    isDefault: "Default agent",
    yes: "Yes",
    no: "No",
    makeDefaultTitle: (name: string) => `Make ${name} the default agent?`,
    makeDefaultBody: (prev: string | null) =>
      `It answers when nobody picked an agent: iMessage, a new chat.${prev ? ` ${prev} stops being the default.` : ""}`,
    makeDefault: "Make default",
    running: "How it works",
    model: "Default model",
    tools: "Tools",
    toolsCount: (on: number, all: number) => `${on} of ${all}`,
    mcp: "MCP servers",
    skills: "Skills",
    triggers: "Triggers",
    on: "On",
    off: "Off",
    newTrigger: "New trigger",
    memory: "Memory",
    notes: "Agent notes",
    users: "User profiles",
    chars: (n: number) => `${n} chars`,
    empty: "Empty",
    masterLine: "Default agent: it answers when nobody picked an agent",
    proactiveLine: "Proactive: a trigger wakes it without anybody writing to it",
  },
  fr: {
    back: (name: string) => `Retour à ${name}`,
    identity: "Identité",
    name: "Nom",
    shape: "Forme",
    color: "Couleur",
    personality: "Personnalité",
    role: "Rôle",
    isDefault: "Agent par défaut",
    yes: "Oui",
    no: "Non",
    makeDefaultTitle: (name: string) => `Faire de ${name} l'agent par défaut ?`,
    makeDefaultBody: (prev: string | null) =>
      `Il répond quand personne n'a choisi d'agent : iMessage, une nouvelle discussion.${prev ? ` ${prev} ne le sera plus.` : ""}`,
    makeDefault: "Définir par défaut",
    running: "Fonctionnement",
    model: "Modèle par défaut",
    tools: "Outils",
    toolsCount: (on: number, all: number) => `${on} sur ${all}`,
    mcp: "Serveurs MCP",
    skills: "Skills",
    triggers: "Déclencheurs",
    on: "Actif",
    off: "Coupé",
    newTrigger: "Nouveau déclencheur",
    memory: "Mémoire",
    notes: "Notes de l'agent",
    users: "Profils des utilisateurs",
    chars: (n: number) => `${n} car.`,
    empty: "Vide",
    masterLine: "Agent par défaut : il répond quand personne n'a choisi d'agent",
    proactiveLine: "Proactif : un déclencheur le réveille sans qu'on lui écrive",
  },
});

/** What used to be a tab: a row of the agent's page opens it, « Retour » comes back. */
export type Tab = "Profil" | "Personnalité" | "Modèle" | "Outils" | "Skills" | "Déclencheurs" | "Mémoire";

/**
 * Figma « Agora v3 · réglages des agents »: the agent selected in Paramètres › Agents, in the right
 * pane. Its head (figure, name, what it is), then cards of rows; each row opens what it sums up.
 */
export function AgentDetail({ agent }: { agent: AdminAgent }) {
  return (
    <SettingsPage>
      <AgentEditor key={agent.id} agent={agent} />
    </SettingsPage>
  );
}

/** An agent's settings: in Paramètres › Agents and in the thread panel (`initialTab` opens one part). */
export function AgentEditor({ agent, initialTab }: { agent: AdminAgent; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab | null>(initialTab ?? null);
  const t = useT(pageMessages);
  const mark = useAgentMark(agent.id);
  const head = (
    <IdentityHeader
      media={<AgentAvatar agent={{ id: agent.id, avatar: { shape: agent.avatarShape, color: agent.avatarColor } }} className="size-14" lively />}
      name={agent.name}
      line={mark === "master" ? t.masterLine : mark === "proactive" ? t.proactiveLine : undefined}
    />
  );
  if (!tab)
    return (
      <>
        {head}
        <AgentOverview agent={agent} open={setTab} />
      </>
    );
  return (
    <>
      <div>
        <Button variant="ghost" size="sm" className="-ml-2" onClick={() => setTab(null)}>
          {t.back(agent.name)}
        </Button>
      </div>
      {head}
      {tab === "Profil" && <AgentProfile key={agent.id} agent={agent} />}
      {tab === "Personnalité" && <AgentSoul agentId={agent.id} agentName={agent.name} />}
      {tab === "Modèle" && <ModelSection agentId={agent.id} />}
      {tab === "Outils" && (
        <div className="flex flex-col gap-4">
          <McpSection agentId={agent.id} botName={agent.name} isDefault={agent.hermesProfile === "default"} />
          <ToolsSection agentId={agent.id} />
        </div>
      )}
      {tab === "Skills" && <SkillsSection agentId={agent.id} />}
      {tab === "Déclencheurs" && <AgentWebhooks agentId={agent.id} />}
      {tab === "Mémoire" && <AgentMemory agentId={agent.id} />}
    </>
  );
}

/** The cards of rows: each value read from the part it opens (same queries, so the cache is shared). */
function AgentOverview({ agent, open }: { agent: AdminAgent; open: (tab: Tab) => void }) {
  const t = useT(pageMessages);
  const shapes = useT(shapeMessages);
  const qc = useQueryClient();
  const id = agent.id;
  const model = useQuery({ queryKey: ["hermes", "model", id], queryFn: () => api<ModelOptions>(`/admin/hermes/agents/${id}/model`) });
  const tools = useQuery({ queryKey: ["hermes", "toolsets", id], queryFn: () => api<Toolset[]>(`/admin/hermes/agents/${id}/toolsets`) });
  const mcp = useQuery({ queryKey: ["hermes", "agent-mcp", id], queryFn: () => api<AgentMcp[]>(`/admin/hermes/agents/${id}/mcp`) });
  const skills = useQuery(agentSkillsQuery(id));
  const hooks = useQuery({ queryKey: ["agents", id, "webhooks"], queryFn: () => api<BotWebhook[]>(`/agents/${id}/webhooks`) });
  const memory = useQuery({ queryKey: ["hermes", "agent-memory", id], queryFn: () => api<{ notes: string; users: string }>(`/admin/hermes/agents/${id}/memory`) });
  const agents = useQuery(adminAgentsQuery);
  const master = agents.data?.find((a) => a.master);
  const isMaster = master?.id === id;
  const makeDefault = useMutation({
    mutationFn: () => api(`/admin/agents/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ master: true }) }),
    onSuccess: () => Promise.all([adminAgentsQuery.queryKey, agentsQuery.queryKey, agentMarksQuery.queryKey].map((queryKey) => qc.invalidateQueries({ queryKey }))),
  });
  const chars = (text: string | undefined) => (text === undefined ? undefined : text.trim() ? t.chars(text.trim().length) : t.empty);
  return (
    <>
      <SettingsSection title={t.identity}>
        <SettingsCard>
          <SettingsItem label={t.name} value={agent.name} onClick={() => open("Profil")} />
          <SettingsItem label={t.shape} value={shapes.shapes[agent.avatarShape]} onClick={() => open("Profil")} />
          {!isMaster && (
            <SettingsItem label={t.color} onClick={() => open("Profil")}>
              <AgentAvatar agent={{ avatar: { color: agent.avatarColor, shape: "circle" } }} className="size-4" />
            </SettingsItem>
          )}
          <SettingsItem label={t.personality} onClick={() => open("Personnalité")} />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t.role}>
        <SettingsCard>
          <SettingsItem
            label={t.isDefault}
            value={agents.data ? (isMaster ? t.yes : t.no) : undefined}
            chevron={!isMaster}
            disabled={makeDefault.isPending}
            onClick={
              isMaster || !agents.data
                ? undefined
                : async () =>
                    (await confirmAction({ title: t.makeDefaultTitle(agent.name), description: t.makeDefaultBody(master?.name ?? null), action: t.makeDefault })) &&
                    makeDefault.mutate()
            }
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t.running}>
        <SettingsCard>
          <SettingsItem label={t.model} value={model.data?.defaultModel} onClick={() => open("Modèle")} />
          <SettingsItem
            label={t.tools}
            value={tools.data ? t.toolsCount(tools.data.filter((x) => x.enabled).length, tools.data.length) : undefined}
            onClick={() => open("Outils")}
          />
          <SettingsItem label={t.mcp} value={mcp.data ? String(mcp.data.filter((x) => x.enabled).length) : undefined} onClick={() => open("Outils")} />
          <SettingsItem label={t.skills} value={skills.data ? String(skills.data.filter((x) => x.enabled).length) : undefined} onClick={() => open("Skills")} />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t.triggers}>
        <SettingsCard>
          {hooks.data?.map((h) => (
            <SettingsItem key={h.id} label={h.name} value={h.enabled ? t.on : t.off} valueTone={h.enabled ? "success" : undefined} onClick={() => open("Déclencheurs")} />
          ))}
          <SettingsItem label={<span className="text-muted-foreground">{t.newTrigger}</span>} onClick={() => open("Déclencheurs")} />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t.memory}>
        <SettingsCard>
          <SettingsItem label={t.notes} value={chars(memory.data?.notes)} onClick={() => open("Mémoire")} />
          <SettingsItem label={t.users} value={chars(memory.data?.users)} onClick={() => open("Mémoire")} />
        </SettingsCard>
      </SettingsSection>
    </>
  );
}

function ModelSection({ agentId }: { agentId: string }) {
  const t = useT(messages);
  const c = useT(common);
  const qc = useQueryClient();
  const key = ["hermes", "model", agentId];
  const { data, isPending, error } = useQuery({ queryKey: key, queryFn: () => api<ModelOptions>(`/admin/hermes/agents/${agentId}/model`) });
  const save = useMutation({
    mutationFn: (model: string) => api(`/admin/hermes/agents/${agentId}/model`, { method: "PUT", body: JSON.stringify({ model }) }),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: ["models"] });
    },
    meta: { success: c.saved },
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.defaultModel}</CardTitle>
        <CardDescription>
          {t.modelIntro}
          {data && ` ${t.modelList} ${data.provider}.`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isPending ? (
          <Loading />
        ) : !data ? (
          <LoadError error={error} />
        ) : data.models.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t.modelsEmpty}</p>
        ) : (
          <RadioGroup aria-label={t.defaultModel} value={data.defaultModel} onValueChange={(v) => save.mutate(v as string)} disabled={save.isPending}>
            {data.models.map((m) => (
              <Field key={m.id} orientation="horizontal">
                <RadioGroupItem value={m.id} id={`model-${agentId}-${m.id}`} />
                <FieldContent>
                  <FieldLabel htmlFor={`model-${agentId}-${m.id}`}>{m.id}</FieldLabel>
                  {m.reasoning && <FieldDescription>{t.reasoning}</FieldDescription>}
                </FieldContent>
              </Field>
            ))}
          </RadioGroup>
        )}
      </CardContent>
    </Card>
  );
}

function ToolsSection({ agentId }: { agentId: string }) {
  const m = useT(messages);
  const qc = useQueryClient();
  const key = ["hermes", "toolsets", agentId];
  const { data, isPending, error } = useQuery({ queryKey: key, queryFn: () => api<Toolset[]>(`/admin/hermes/agents/${agentId}/toolsets`) });
  const toggle = useMutation({
    mutationFn: ({ name, enabled }: { name: string; enabled: boolean }) =>
      api(`/admin/hermes/agents/${agentId}/toolsets/${name}`, { method: "PUT", body: JSON.stringify({ enabled }) }),
    onMutate: ({ name, enabled }) => qc.setQueryData<Toolset[]>(key, (xs) => xs?.map((t) => (t.name === name ? { ...t, enabled } : t))),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
  return (
    <ListCard>
      <ListCardHeader>
        <CardTitle>{m.tabs.Outils}</CardTitle>
        <CardDescription>{m.toolsIntro}</CardDescription>
      </ListCardHeader>
      {isPending || !data?.length ? (
        <CardContent className="py-(--card-spacing)">
          {isPending ? <Loading /> : !data ? <LoadError error={error} /> : <p className="text-sm text-muted-foreground">{m.toolsEmpty}</p>}
        </CardContent>
      ) : (
        <ListCardRows>
          {data.map((t) => (
            <SettingRow
              key={t.name}
              title={withoutEmoji(t.label)}
              description={[t.description, !t.configured && m.needsConfig, t.risky && m.riskyNote].filter(Boolean).join(" ")}
            >
              <Switch
                aria-label={withoutEmoji(t.label)}
                checked={t.enabled}
                onCheckedChange={async (enabled) => {
                  if (enabled && t.risky && !(await confirmAction({ title: m.riskyTitle(withoutEmoji(t.label)), description: m.riskyBody, action: m.riskyAction }))) return;
                  toggle.mutate({ name: t.name, enabled });
                }}
              />
            </SettingRow>
          ))}
        </ListCardRows>
      )}
    </ListCard>
  );
}

function McpSection({ agentId, botName, isDefault }: { agentId: string; botName: string; isDefault: boolean }) {
  const t = useT(messages);
  const k = useT(connectors);
  const qc = useQueryClient();
  const [credentials, setCredentials] = useState<AgentMcp | null>(null);
  const key = ["hermes", "agent-mcp", agentId];
  const { data, isPending, error } = useQuery({ queryKey: key, queryFn: () => api<AgentMcp[]>(`/admin/hermes/agents/${agentId}/mcp`) });
  const { data: types } = useQuery({ queryKey: ["hermes", "mcp", "types"], queryFn: () => api<Record<string, IntegrationType>>("/admin/hermes/mcp/types") });
  const toggle = useMutation({
    mutationFn: ({ name, enabled }: { name: string; enabled: boolean }) =>
      api(`/admin/hermes/agents/${agentId}/mcp/${name}`, { method: "PUT", body: JSON.stringify({ enabled }) }),
    onMutate: ({ name, enabled }) => qc.setQueryData<AgentMcp[]>(key, (xs) => xs?.map((m) => (m.name === name ? { ...m, enabled } : m))),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
  return (
    <ListCard>
      <ListCardHeader>
        <CardTitle>{t.mcpTitle}</CardTitle>
        <CardDescription>{isDefault ? t.mcpDefault : t.mcpIntro}</CardDescription>
      </ListCardHeader>
      {isPending || !data?.length ? (
        <CardContent className="py-(--card-spacing)">
          {isPending ? <Loading /> : !data ? <LoadError error={error} /> : <p className="text-sm text-muted-foreground">{t.mcpEmpty}</p>}
        </CardContent>
      ) : (
        <ListCardRows>
          {data.map((m) => (
            // The server's address stays out of the text: it shows on hover.
            <SettingRow
              key={m.name}
              title={m.name}
              hint={m.url ?? m.command}
              media={<IntegrationIcon type={types?.[m.name] ?? guessIntegrationType(m.name)} className="size-5" />}
              description={!m.instanceEnabled ? t.mcpInstanceOff : m.ownVariables.length ? k.ownCredentials : undefined}
            >
              {/* A local connector can run with this bot's own values, in place of the instance's. */}
              {!isDefault && m.instanceEnabled && m.fields.length > 0 && (
                <Button variant="ghost" size="sm" onClick={() => setCredentials(m)}>
                  {k.credentials}
                </Button>
              )}
              <Switch
                aria-label={m.name}
                checked={m.enabled}
                disabled={isDefault || !m.instanceEnabled}
                onCheckedChange={(enabled) => toggle.mutate({ name: m.name, enabled })}
              />
            </SettingRow>
          ))}
        </ListCardRows>
      )}
      <AgentMcpCredentials agentId={agentId} botName={botName} server={credentials} onClose={() => setCredentials(null)} />
    </ListCard>
  );
}

function SkillsSection({ agentId }: { agentId: string }) {
  const t = useT(messages);
  const qc = useQueryClient();
  const query = agentSkillsQuery(agentId);
  const key = query.queryKey;
  const [filter, setFilter] = useState("");
  /** Hermes uninstalling a skill in the background: its action id and the skill, said by a toast until it's done. */
  const [action, setAction] = useState<{ id: string; skill: string } | null>(null);
  const { data: skills, isPending, error } = useQuery(query);
  const toggle = useMutation({
    mutationFn: ({ name, enabled }: { name: string; enabled: boolean }) =>
      api(`/admin/hermes/agents/${agentId}/skills/${encodeURIComponent(name)}`, { method: "PUT", body: JSON.stringify({ enabled }) }),
    onMutate: ({ name, enabled }) => qc.setQueryData<Skill[]>(key, (xs) => xs?.map((s) => (s.name === name ? { ...s, enabled } : s))),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: ["commands"] });
    },
  });
  const remove = useMutation({
    mutationFn: (name: string) => api<{ name?: string }>(`/admin/hermes/agents/${agentId}/skills/${encodeURIComponent(name)}`, { method: "DELETE" }),
    onSuccess: (r, skill) => {
      if (!r?.name) return void qc.invalidateQueries({ queryKey: key });
      setAction({ id: r.name, skill });
      toast.loading(t.uninstalling, { id: r.name });
    },
  });
  useAction(action?.id ?? null, (ok) => {
    if (action) toast[ok ? "success" : "error"](ok ? t.uninstalled(action.skill) : t.uninstallFailed(action.skill), { id: action.id });
    setAction(null);
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: ["commands"] });
  });

  const list = (skills ?? []).filter((s) => `${s.name} ${s.description} ${s.category ?? ""}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <ListCard>
      <ListCardHeader>
        <CardTitle>
          {t.skillsTitle}
          {skills && ` (${skills.length})`}
        </CardTitle>
        <CardDescription>{t.skillsHint}</CardDescription>
      </ListCardHeader>
      <CardContent className="flex flex-col gap-3 py-(--card-spacing)">
        <Input aria-label={t.filterSkills} value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t.filter} />
        {isPending ? (
          <Loading />
        ) : !skills ? (
          <LoadError error={error} />
        ) : (
          list.length === 0 && <p className="text-sm text-muted-foreground">{skills.length ? t.skillsNoMatch : t.skillsEmpty}</p>
        )}
      </CardContent>
      {list.length > 0 && (
        <ListCardRows>
          {list.map((s) => (
            <SettingRow
              key={s.name}
              title={
                <>
                  {s.name}
                  {s.category && <span className="text-muted-foreground">{s.category}</span>}
                </>
              }
              description={s.description}
            >
              {s.provenance && s.provenance !== "bundled" && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t.uninstall(s.name)}
                  title={t.uninstall(s.name)}
                  disabled={!!action}
                  onClick={async () =>
                    (await confirmAction({ title: t.uninstallTitle(s.name), description: t.uninstallBody, action: t.uninstallAction })) && remove.mutate(s.name)
                  }
                >
                  <TrashIcon />
                </Button>
              )}
              <Switch aria-label={s.name} checked={s.enabled} onCheckedChange={(enabled) => toggle.mutate({ name: s.name, enabled })} />
            </SettingRow>
          ))}
        </ListCardRows>
      )}
    </ListCard>
  );
}

/** Hermes prefixes toolset labels with an emoji ("🔍 Web Search"): the list stays text-only. */
const withoutEmoji = (label: string) => label.replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, "");

/** A row of a settings list: a tool, a server or a skill, with its controls on the right. */
function SettingRow(props: { title: ReactNode; description?: ReactNode; hint?: string; media?: ReactNode; children: ReactNode }) {
  return (
    <Item size="xs" role="listitem" title={props.hint} className="flex-nowrap">
      {props.media && <ItemMedia>{props.media}</ItemMedia>}
      <ItemContent className="min-w-0">
        <ItemTitle>{props.title}</ItemTitle>
        {props.description && <ItemDescription className="truncate">{props.description}</ItemDescription>}
      </ItemContent>
      <ItemActions>{props.children}</ItemActions>
    </Item>
  );
}
