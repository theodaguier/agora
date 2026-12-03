import { confirmAction } from "@/lib/confirm";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftIcon, IntegrationIcon, TrashIcon } from "@/components/icons";
import { useEffect, useState, type ReactNode } from "react";
import { AgentAvatar } from "@/components/AgentAvatar";
import { IdentityHeader, SettingsCard, SettingsItem, SettingsPage, SettingsSection } from "@/components/settings/parts";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription } from "@/components/ui/field";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FormLabel } from "@/components/FormLabel";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { AGENT_SHAPES, guessIntegrationType, shade, type IntegrationType } from "@agora/core";
import { agentAccent, avatarColors, type AvatarShape } from "@/lib/agent-avatar";
import { Switch } from "@/components/ui/switch";
import { api, type AdminAgent, type AgentMailState, type BotWebhook, type ModelOptions, type Skill, type Toolset } from "@/lib/api";
import { useAgentMark } from "@/lib/agent-marks";
import { shapeMessages } from "./AvatarPicker";
import { AgentMemory, AgentSoul } from "./AgentSoul";
import { TriggerDialogs } from "./AgentWebhooks";
import { integrationsQuery } from "./AppIntegrations";
import { AgentMcpCredentials, type AgentMcp } from "./AgentMcpCredentials";
import { toast } from "sonner";
import { common, connectors } from "@agora/core/i18n";
import { defineMessages, useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { adminAgentsQuery, agentMarksQuery, agentsQuery, agentSkillsQuery, conversationsQuery } from "@/lib/queries";
import { LoadError, Loading, useAction } from "./ui";

const messages = defineMessages<{
  tabs: Record<"Profil" | "Personnalité" | "Modèle" | "Outils" | "Skills" | "Déclencheurs" | "Mémoire", string>;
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
  applied: string;
  mcpDefaultShort: string;
  skillsCount: (n: number) => string;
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
    applied: "Applied from the next message",
    mcpDefaultShort: "The default profile uses all the instance's servers",
    skillsCount: (n: number) => `${n} installed, add more from the Marketplace`,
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
    applied: "Pris en compte dès le message suivant",
    mcpDefaultShort: "Le profil par défaut utilise tous les serveurs de l'instance",
    skillsCount: (n: number) => `${n} installées, ajoute-en depuis le Marketplace`,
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
    back: (name: string) => name,
    rename: (name: string) => `Rename ${name}`,
    profile: (p: string) => `Hermes profile: ${p}. Set when the agent was created.`,
    colors: ["Brown", "Green", "Orange", "Blue", "Teal", "Violet", "Grey", "Red"],
    memoryPage: "Memory",
    identity: "Identity",
    name: "Name",
    shape: "Shape",
    color: "Color",
    personality: "Personality",
    mail: "Mail address",
    mailTitle: (name: string) => `${name}'s mail address`,
    mailHint: (name: string) => `Forward it mail. Mail from people who can use ${name} arrives directly; mail from other senders waits until someone accepts it.`,
    mailLabel: "Address",
    copy: "Copy the address",
    copied: "Copied",
    mails: "Mails",
    senders: "Accepted senders",
    waiting: "Waiting",
    sendersHint: (name: string) => `Their mail reaches ${name} directly, without waiting to be accepted. People who can use ${name} don't need to be here.`,
    waitingHint: "Each person who can use the agent has the card in their conversation with it.",
    remove: "Remove",
    accept: "Accept",
    refuse: "Refuse",
    close: "Close",
    noSenders: "No accepted senders yet.",
    noWaiting: "Nothing waiting.",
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
    back: (name: string) => name,
    rename: (name: string) => `Renommer ${name}`,
    profile: (p: string) => `Profil Hermes : ${p}. Fixé à la création de l'agent.`,
    colors: ["Marron", "Vert", "Orange", "Bleu", "Turquoise", "Violet", "Gris", "Rouge"],
    memoryPage: "Mémoire",
    identity: "Identité",
    name: "Nom",
    shape: "Forme",
    color: "Couleur",
    personality: "Personnalité",
    mail: "Adresse mail",
    mailTitle: (name: string) => `Adresse mail de ${name}`,
    mailHint: (name: string) => `Transfère-lui des mails. Ceux des personnes qui ont accès à ${name} arrivent directement ; ceux des autres expéditeurs attendent qu'on les accepte.`,
    mailLabel: "Adresse",
    copy: "Copier l'adresse",
    copied: "Copiée",
    mails: "Mails",
    senders: "Expéditeurs acceptés",
    waiting: "En attente",
    sendersHint: (name: string) => `Leurs mails arrivent directement chez ${name}, sans attendre qu'on les accepte. Les personnes qui ont accès à ${name} n'ont pas besoin d'y être.`,
    waitingHint: "Chaque personne qui a accès à l'agent a la carte dans sa discussion avec lui.",
    remove: "Retirer",
    accept: "Accepter",
    refuse: "Refuser",
    close: "Fermer",
    noSenders: "Aucun expéditeur accepté pour l'instant.",
    noWaiting: "Rien en attente.",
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

/** What needs room opens as a page of its own (Figma « réglages des agents · actions »). */
export type Tab = "Personnalité" | "Outils" | "Skills" | "Mémoire";

/**
 * Figma « Agora v3 · réglages des agents »: the agent selected in Paramètres › Agents, in the right
 * pane. Its head (figure, name, what it is), then cards of rows.
 */
export function AgentDetail({ agent }: { agent: AdminAgent }) {
  return (
    <SettingsPage>
      <AgentEditor key={agent.id} agent={agent} />
    </SettingsPage>
  );
}

/**
 * An agent's settings, as the Users page: a short value is picked in place (a menu, a small dialog),
 * what needs room (personality, tools, skills, memory) opens as a page with « ← name » on top.
 * `embedded`: in the thread's sheet, whose own head already names the agent.
 */
export function AgentEditor({ agent, embedded }: { agent: AdminAgent; embedded?: boolean }) {
  const [tab, setTab] = useState<Tab | null>(null);
  const t = useT(pageMessages);
  const mark = useAgentMark(agent.id);
  if (tab)
    return (
      <>
        <div className="-mb-4 flex flex-col items-start gap-3">
          <Button variant="ghost" size="sm" className="-ml-2 gap-2 font-normal" onClick={() => setTab(null)}>
            <ArrowLeftIcon />
            {t.back(agent.name)}
          </Button>
          <h2 className="text-title font-semibold">{tab === "Mémoire" ? t.memoryPage : tab === "Outils" ? t.tools : tab === "Skills" ? t.skills : t.personality}</h2>
        </div>
        {tab === "Personnalité" && <AgentSoul agentId={agent.id} agentName={agent.name} />}
        {tab === "Outils" && (
          <>
            <McpSection agentId={agent.id} botName={agent.name} isDefault={agent.hermesProfile === "default"} />
            <ToolsSection agentId={agent.id} />
          </>
        )}
        {tab === "Skills" && <SkillsSection agentId={agent.id} />}
        {tab === "Mémoire" && <AgentMemory agentId={agent.id} />}
      </>
    );
  return (
    <>
      {!embedded && (
        <IdentityHeader
          media={<AgentAvatar agent={{ id: agent.id, avatar: { shape: agent.avatarShape, color: agent.avatarColor } }} className="size-14" lively />}
          name={agent.name}
          line={mark === "master" ? t.masterLine : mark === "proactive" ? t.proactiveLine : undefined}
        />
      )}
      <AgentOverview agent={agent} open={setTab} />
    </>
  );
}

/** The cards of rows: each value read from the part it opens (same queries, so the cache is shared). */
function AgentOverview({ agent, open }: { agent: AdminAgent; open: (tab: Tab) => void }) {
  const t = useT(pageMessages);
  const shapes = useT(shapeMessages);
  const c = useT(common);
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
  const [renaming, setRenaming] = useState(false);
  const [editingMail, setEditingMail] = useState(false);
  const [mailList, setMailList] = useState<"senders" | "waiting" | null>(null);
  const mail = useQuery({ ...agentMailQuery(id), enabled: !!agent.mailbox });
  // The agents' mail domain (Settings › Integrations › Resend): without it, no address to show.
  const mailDomain = useQuery(integrationsQuery).data?.find((i) => i.id === "resend")?.values.inboundDomain;
  const [trigger, setTrigger] = useState<BotWebhook | true | null>(null);
  // Name, shape and colour show everywhere: list, threads, headers.
  const patch = useMutation({
    mutationFn: (body: Partial<Pick<AdminAgent, "name" | "avatarShape" | "avatarColor">> | { master: true } | { mailbox: string }) =>
      api(`/admin/agents/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: () =>
      Promise.all(
        [adminAgentsQuery.queryKey, agentsQuery.queryKey, agentMarksQuery.queryKey, conversationsQuery.queryKey, ["conversation"]].map((queryKey) =>
          qc.invalidateQueries({ queryKey }),
        ),
      ),
  });
  const setModel = useMutation({
    mutationFn: (value: string) => api(`/admin/hermes/agents/${id}/model`, { method: "PUT", body: JSON.stringify({ model: value }) }),
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: ["hermes", "model", id] }), qc.invalidateQueries({ queryKey: ["models"] })]),
  });
  const chars = (text: string | undefined) => (text === undefined ? undefined : text.trim() ? t.chars(text.trim().length) : t.empty);
  const accent = agentAccent(agent.avatarColor);
  return (
    <>
      <SettingsSection title={t.identity}>
        <SettingsCard>
          <SettingsItem label={t.name} value={agent.name} onClick={() => setRenaming(true)} />
          <DropdownMenu>
            <DropdownMenuTrigger render={<SettingsItem label={t.shape} value={shapes.shapes[agent.avatarShape]} interactive />} />
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuRadioGroup value={agent.avatarShape} onValueChange={(v) => v !== agent.avatarShape && patch.mutate({ avatarShape: v as AvatarShape })}>
                {(Object.keys(AGENT_SHAPES) as AvatarShape[]).map((s) => (
                  <DropdownMenuRadioItem key={s} value={s}>
                    <AgentAvatar agent={{ avatar: { color: agent.avatarColor, shape: s } }} className="size-4" />
                    {shapes.shapes[s]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {!isMaster && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<SettingsItem label={t.color} value={t.colors[avatarColors.indexOf(accent)]} interactive />} />
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuRadioGroup value={accent} onValueChange={(v) => v !== accent && patch.mutate({ avatarColor: v as string })}>
                  {avatarColors.map((col, i) => (
                    <DropdownMenuRadioItem key={col} value={col}>
                      <ColorDot color={col} />
                      {t.colors[i]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {mailDomain && agent.mailbox && <SettingsItem label={t.mail} value={`${agent.mailbox}@${mailDomain}`} onClick={() => setEditingMail(true)} />}
          <SettingsItem label={t.personality} onClick={() => open("Personnalité")} />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t.role}>
        <SettingsCard>
          <SettingsItem
            label={t.isDefault}
            value={agents.data ? (isMaster ? t.yes : t.no) : undefined}
            chevron={!isMaster}
            disabled={patch.isPending}
            onClick={
              isMaster || !agents.data
                ? undefined
                : async () =>
                    (await confirmAction({ title: t.makeDefaultTitle(agent.name), description: t.makeDefaultBody(master?.name ?? null), action: t.makeDefault })) &&
                    patch.mutate({ master: true })
            }
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t.running}>
        <SettingsCard>
          <DropdownMenu>
            <DropdownMenuTrigger render={<SettingsItem label={t.model} value={model.data?.defaultModel} interactive disabled={!model.data?.models.length} />} />
            <DropdownMenuContent align="end" className="max-h-80 w-64">
              <DropdownMenuRadioGroup value={model.data?.defaultModel} onValueChange={(v) => v !== model.data?.defaultModel && setModel.mutate(v as string)}>
                {model.data?.models.map((m) => (
                  <DropdownMenuRadioItem key={m.id} value={m.id}>
                    {m.id}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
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
            <SettingsItem key={h.id} label={h.name} value={h.enabled ? t.on : t.off} valueTone={h.enabled ? "success" : undefined} onClick={() => setTrigger(h)} />
          ))}
          <SettingsItem label={<span className="text-muted-foreground">{t.newTrigger}</span>} onClick={() => setTrigger(true)} />
        </SettingsCard>
      </SettingsSection>
      {mailDomain && agent.mailbox && mail.data && (
        <SettingsSection title={t.mails}>
          <SettingsCard>
            <SettingsItem label={t.senders} value={String(mail.data.senders.length)} onClick={() => setMailList("senders")} />
            <SettingsItem
              label={t.waiting}
              value={String(mail.data.pending.length)}
              valueTone={mail.data.pending.length ? "warning" : undefined}
              onClick={() => setMailList("waiting")}
            />
          </SettingsCard>
        </SettingsSection>
      )}
      <SettingsSection title={t.memory}>
        <SettingsCard>
          <SettingsItem label={t.notes} value={chars(memory.data?.notes)} onClick={() => open("Mémoire")} />
          <SettingsItem label={t.users} value={chars(memory.data?.users)} onClick={() => open("Mémoire")} />
        </SettingsCard>
      </SettingsSection>
      <TriggerDialogs agentId={id} form={trigger} onForm={setTrigger} />
      {mailDomain && agent.mailbox && (
        <MailboxDialog
          open={editingMail}
          mailbox={agent.mailbox}
          domain={mailDomain}
          name={agent.name}
          saving={patch.isPending}
          onClose={() => setEditingMail(false)}
          onSave={(mailbox) => patch.mutate({ mailbox }, { onSuccess: () => setEditingMail(false) })}
        />
      )}
      {mail.data && <MailListDialog agentId={id} agentName={agent.name} list={mailList} state={mail.data} onClose={() => setMailList(null)} />}
      <RenameDialog
        open={renaming}
        name={agent.name}
        title={t.rename(agent.name)}
        hint={t.profile(agent.hermesProfile)}
        label={t.name}
        saving={patch.isPending}
        saveLabel={patch.isPending ? c.saving : c.save}
        cancelLabel={c.cancel}
        onClose={() => setRenaming(false)}
        onSave={(name) => patch.mutate({ name }, { onSuccess: () => setRenaming(false) })}
      />
    </>
  );
}

const agentMailQuery = (agentId: string) => ({ queryKey: ["agents", agentId, "mail"], queryFn: () => api<AgentMailState>(`/agents/${agentId}/mail`) });

/** Figma « Expéditeurs acceptés · dialogue »: who gets in without waiting, or what waits, one row each. */
function MailListDialog({ agentId, agentName, list, state, onClose }: { agentId: string; agentName: string; list: "senders" | "waiting" | null; state: AgentMailState; onClose: () => void }) {
  const t = useT(pageMessages);
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: agentMailQuery(agentId).queryKey });
  const remove = useMutation({
    mutationFn: (address: string) => api<AgentMailState>(`/agents/${agentId}/mail/senders/${encodeURIComponent(address)}`, { method: "DELETE" }),
    onSuccess: (next) => qc.setQueryData(agentMailQuery(agentId).queryKey, next),
  });
  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "accept" | "refuse" }) => api(`/mail-requests/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ decision }) }),
    onSettled: (_r, _e, v) => Promise.all([refresh(), qc.invalidateQueries({ queryKey: ["mail-request", v.id] })]),
  });
  type Row = { key: string; title: string; sub?: string; actions: { label: string; danger: boolean; run: () => void }[] };
  const rows: Row[] =
    list === "senders"
      ? state.senders.map((s) => ({ key: s.address, title: s.address, actions: [{ label: t.remove, danger: true, run: () => remove.mutate(s.address) }] }))
      : state.pending.map((p) => ({
          key: p.id,
          title: p.senderName ? `${p.senderName} (${p.sender})` : p.sender,
          sub: p.subject,
          actions: [
            { label: t.refuse, danger: true, run: () => decide.mutate({ id: p.id, decision: "refuse" }) },
            { label: t.accept, danger: false, run: () => decide.mutate({ id: p.id, decision: "accept" }) },
          ],
        }));
  const busy = remove.isPending || decide.isPending;
  return (
    <Dialog open={!!list} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{list === "senders" ? t.senders : t.waiting}</DialogTitle>
        </DialogHeader>
        {rows.length ? (
          <SettingsCard>
            {rows.map((r) => (
              <SettingsItem
                key={r.key}
                label={r.sub ? <span className="flex min-w-0 flex-col"><span className="truncate">{r.title}</span><span className="truncate text-muted-foreground">{r.sub}</span></span> : r.title}
                chevron={false}
                value={
                  <span className="flex gap-3">
                    {r.actions.map((a) => (
                      <button key={a.label} type="button" disabled={busy} className={cn("outline-none disabled:opacity-50", a.danger ? "text-destructive" : "text-foreground")} onClick={a.run}>
                        {a.label}
                      </button>
                    ))}
                  </span>
                }
              />
            ))}
          </SettingsCard>
        ) : (
          <p className="text-ui text-muted-foreground">{list === "senders" ? t.noSenders : t.noWaiting}</p>
        )}
        <p className="text-ui text-muted-foreground">{list === "senders" ? t.sendersHint(agentName) : t.waitingHint}</p>
        <DialogFooter>
          <DialogClose render={<Button />}>{t.close}</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The agent's mail address: what goes before the @ can change, the domain is the instance's. */
function MailboxDialog(props: {
  open: boolean;
  mailbox: string;
  domain: string;
  name: string;
  saving: boolean;
  onClose: () => void;
  onSave: (mailbox: string) => void;
}) {
  const t = useT(pageMessages);
  const c = useT(common);
  const [value, setValue] = useState(props.mailbox);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (props.open) {
      setValue(props.mailbox);
      setCopied(false);
    }
  }, [props.open, props.mailbox]);
  const next = value.trim().toLowerCase();
  const valid = /^[a-z0-9](?:[a-z0-9.-]{0,38}[a-z0-9])?$/.test(next);
  return (
    <Dialog open={props.open} onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && next !== props.mailbox) props.onSave(next);
          }}
        >
          <DialogHeader>
            <DialogTitle>{t.mailTitle(props.name)}</DialogTitle>
          </DialogHeader>
          <Field>
            <FormLabel htmlFor="agent-mailbox" required>
              {t.mailLabel}
            </FormLabel>
            <InputGroup>
              <InputGroupInput id="agent-mailbox" autoFocus autoComplete="off" spellCheck={false} maxLength={40} value={value} onChange={(e) => setValue(e.target.value)} />
              <InputGroupAddon align="inline-end">
                <InputGroupText>@{props.domain}</InputGroupText>
              </InputGroupAddon>
            </InputGroup>
            <FieldDescription>{t.mailHint(props.name)}</FieldDescription>
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="sm:mr-auto"
              onClick={async () => {
                await navigator.clipboard.writeText(`${props.mailbox}@${props.domain}`);
                setCopied(true);
              }}
            >
              {copied ? t.copied : t.copy}
            </Button>
            <DialogClose render={<Button type="button" variant="outline" />}>{c.cancel}</DialogClose>
            <Button type="submit" disabled={!valid || next === props.mailbox || props.saving}>
              {props.saving ? c.saving : c.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A palette colour in a menu: its little sphere, lit like the figures. */
function ColorDot({ color }: { color: string }) {
  return <span aria-hidden className="size-4 shrink-0 rounded-full" style={{ background: `radial-gradient(66% 66% at 40% 38%, ${shade(color, 255, 0.22)}, ${color} 60%, ${shade(color, 0, 0.3)})` }} />;
}

/** Figma « Nom · dialogue »: the agent's name, its Hermes profile under it. */
function RenameDialog(props: {
  open: boolean;
  name: string;
  title: string;
  label: string;
  hint: string;
  saving: boolean;
  saveLabel: string;
  cancelLabel: string;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const [value, setValue] = useState(props.name);
  useEffect(() => {
    if (props.open) setValue(props.name);
  }, [props.open, props.name]);
  const valid = !!value.trim() && value.trim() !== props.name;
  return (
    <Dialog open={props.open} onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) props.onSave(value.trim());
          }}
        >
          <DialogHeader>
            <DialogTitle>{props.title}</DialogTitle>
          </DialogHeader>
          <Field>
            <FormLabel htmlFor="agent-rename" required>
              {props.label}
            </FormLabel>
            <Input id="agent-rename" autoFocus required maxLength={60} value={value} onChange={(e) => setValue(e.target.value)} />
            <FieldDescription>{props.hint}</FieldDescription>
          </Field>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>{props.cancelLabel}</DialogClose>
            <Button type="submit" disabled={!valid || props.saving}>
              {props.saveLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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
    <SettingsSection title={m.tabs.Outils} aside={m.applied}>
      {isPending || !data?.length ? (
        isPending ? <Loading /> : !data ? <LoadError error={error} /> : <p className="px-1 text-ui text-muted-foreground">{m.toolsEmpty}</p>
      ) : (
        <SettingsCard>
          {data.map((t) => (
            <SettingRow
              key={t.name}
              title={withoutEmoji(t.label)}
              description={[t.description, !t.configured && m.needsConfig, t.risky && m.riskyNote].filter(Boolean).map((x) => String(x).replace(/\.?$/, ".")).join(" ")}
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
        </SettingsCard>
      )}
    </SettingsSection>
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
    <SettingsSection title={t.mcpTitle} aside={isDefault ? t.mcpDefaultShort : t.applied}>
      {isPending || !data?.length ? (
        isPending ? <Loading /> : !data ? <LoadError error={error} /> : <p className="px-1 text-ui text-muted-foreground">{t.mcpEmpty}</p>
      ) : (
        <SettingsCard>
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
        </SettingsCard>
      )}
      <AgentMcpCredentials agentId={agentId} botName={botName} server={credentials} onClose={() => setCredentials(null)} />
    </SettingsSection>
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
    <SettingsSection title={t.skillsTitle} aside={skills ? t.skillsCount(skills.length) : undefined}>
      <Input aria-label={t.filterSkills} value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t.filter} />
      {isPending ? (
        <Loading />
      ) : !skills ? (
        <LoadError error={error} />
      ) : (
        list.length === 0 && <p className="px-1 text-ui text-muted-foreground">{skills.length ? t.skillsNoMatch : t.skillsEmpty}</p>
      )}
      {list.length > 0 && (
        <SettingsCard>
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
        </SettingsCard>
      )}
    </SettingsSection>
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
