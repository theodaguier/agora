import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouteContext } from "@tanstack/react-router";
import { enUS, fr } from "react-day-picker/locale";
import {
  PROJECT_BOT_ACCESS_OPTIONS,
  PROJECT_STATUSES,
  resourceDomain,
  type CodeRepo,
  type ProjectBotAccess,
  type ProjectInfo,
  type ProjectResource,
  type ProjectStatus,
} from "@agora/core";
import { common } from "@agora/core/i18n";
import { useState, type ReactNode } from "react";
import { AgentAvatar } from "@/components/AgentAvatar";
import { BrandLogo } from "@/components/BrandLogo";
import { PersonAvatar } from "@/components/ConversationAvatar";
import { EmojiPicker } from "@/components/EmojiPicker";
import { FormLabel } from "@/components/FormLabel";
import { MessageText } from "@/components/MessageText";
import { ProjectStatusIcon, useProjectStatusLabel } from "@/components/ProjectMarks";
import { IdentityHeader, SettingsCard, SettingsItem, SettingsPage, SettingsSection } from "@/components/settings/parts";
import { ListCard } from "@/components/list-card";
import { BranchIcon, CloseIcon, ExternalLinkIcon, FolderIcon, LinkIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { CardContent } from "@/components/ui/card";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { defineMessages, useLocale, useT } from "@/i18n";
import { api, conversationPath, type AgentSummary, type ConversationDetail, type Person } from "@/lib/api";
import { confirmAction } from "@/lib/confirm";
import { listTime } from "@/lib/dates";
import { agentsQuery, conversationQuery, conversationsQuery, usersQuery } from "@/lib/queries";
import { openSettings } from "@/lib/settings";
import { closeOrGoHome, closeTab, tabPath } from "@/lib/workspace";
import type { NamedConversation } from "./ProjectListPane";

const messages = defineMessages({
  en: {
    project: "Project",
    name: "Name",
    namePlaceholder: "Project name",
    emoji: "Emoji",
    noEmoji: "No emoji",
    description: "Description",
    descriptionPlaceholder: "What the project is about, in one line",
    noDescription: "None",
    status: "Status",
    lead: "Lead",
    noLead: "No lead",
    repo: "Repository",
    noRepo: "No repository",
    dueOn: "Due date",
    noDueOn: "None",
    context: "Context",
    contextRead: "Read by the bots with every message",
    contextHidden: "Not given to the bots",
    contextEmpty: "Write what the bots should know about the project: its stack, its rules, its decisions.",
    contextEdited: (who: string, when: string) => `Edited by ${who} ${when}`,
    edit: "Edit",
    save: "Save",
    links: "Links",
    addLink: "Add a link",
    url: "Link",
    label: "Name",
    open: (name: string) => `Open ${name}`,
    remove: (name: string) => `Remove ${name}`,
    botAccess: "Bot access",
    access: {
      context: { label: "Context", none: "No access", read: "Read", write: "Read and edit" },
      data: { label: "Data", none: "No access", read: "Read", add: "Read and add" },
      discussions: { label: "Discussions", none: "Leave untouched", rename: "Name untitled ones" },
      sessions: { label: "Code sessions", none: "No default", repo: "Start on the repository" },
    },
    members: "Members",
    people: "People",
    bots: "Bots",
    addMember: "Add a member",
    addBot: "Add a bot",
    findMember: "Find a colleague…",
    findBot: "Find a bot…",
    memberCount: (n: number) => `${n} members`,
    botCount: (n: number) => `${n} bots`,
    nobodyMatches: "No one matches.",
    listUnavailable: "Unreachable for now.",
    addFailed: "Couldn't add them.",
    removeFailed: "Couldn't remove them.",
    removeTitle: (name: string) => `Remove ${name} from the project?`,
    removeBody: "They'll no longer see the project or its discussions. You can add them back later.",
    removeBotBody: "It will no longer answer in the project or its discussions. You can add it back later.",
    removeAction: "Remove",
    findRepo: "Find a repository",
    noRepos: "No repository matches.",
    useRepo: (repo: string) => `Use ${repo}`,
    clearRepo: "Remove the repository",
    githubOff: "GitHub isn't connected to Agora.",
    connectGitHub: "Connect GitHub",
    askAdmin: "GitHub isn't connected to Agora: ask an admin to connect it in Settings.",
    openOnGitHub: "Open on GitHub",
    saveFailed: "Couldn't save.",
    deleteProject: "Delete the project",
    deleteTitle: (name: string) => `Delete « ${name} »?`,
    deleteBody: "Its discussions, their messages and its data are deleted for every member. Its code sessions stay. This can't be undone.",
    delete: "Delete",
    deleteFailed: "Couldn't delete the project.",
  },
  fr: {
    project: "Projet",
    name: "Nom",
    namePlaceholder: "Nom du projet",
    emoji: "Emoji",
    noEmoji: "Sans emoji",
    description: "Description",
    descriptionPlaceholder: "De quoi parle le projet, en une ligne",
    noDescription: "Aucune",
    status: "Statut",
    lead: "Responsable",
    noLead: "Aucun",
    repo: "Dépôt",
    noRepo: "Aucun dépôt",
    dueOn: "Échéance",
    noDueOn: "Aucune",
    context: "Contexte",
    contextRead: "Lu par les bots à chaque message",
    contextHidden: "Pas transmis aux bots",
    contextEmpty: "Écris ce que les bots doivent savoir du projet : sa stack, ses règles, ses décisions.",
    contextEdited: (who: string, when: string) => `Modifié par ${who} ${when}`,
    edit: "Modifier",
    save: "Enregistrer",
    links: "Liens",
    addLink: "Ajouter un lien",
    url: "Lien",
    label: "Nom",
    open: (name: string) => `Ouvrir ${name}`,
    remove: (name: string) => `Retirer ${name}`,
    botAccess: "Accès des bots",
    access: {
      context: { label: "Contexte", none: "Aucun accès", read: "Lire", write: "Lire et modifier" },
      data: { label: "Données", none: "Aucun accès", read: "Lire", add: "Lire et ajouter" },
      discussions: { label: "Discussions", none: "Ne pas y toucher", rename: "Nommer les nouvelles" },
      sessions: { label: "Sessions de code", none: "Pas de dépôt par défaut", repo: "Lancer sur le dépôt" },
    },
    members: "Membres",
    people: "Personnes",
    bots: "Bots",
    addMember: "Ajouter un membre",
    addBot: "Ajouter un bot",
    findMember: "Chercher un collègue…",
    findBot: "Chercher un bot…",
    memberCount: (n: number) => `${n} membres`,
    botCount: (n: number) => `${n} bots`,
    nobodyMatches: "Personne ne correspond.",
    listUnavailable: "Injoignable pour le moment.",
    addFailed: "Ajout impossible.",
    removeFailed: "Retrait impossible.",
    removeTitle: (name: string) => `Retirer ${name} du projet ?`,
    removeBody: "Cette personne ne verra plus le projet ni ses discussions. Tu pourras la rajouter plus tard.",
    removeBotBody: "Il ne répondra plus dans le projet ni dans ses discussions. Tu pourras le rajouter plus tard.",
    removeAction: "Retirer",
    findRepo: "Chercher un dépôt",
    noRepos: "Aucun dépôt ne correspond.",
    useRepo: (repo: string) => `Utiliser ${repo}`,
    clearRepo: "Retirer le dépôt",
    githubOff: "GitHub n'est pas connecté à Agora.",
    connectGitHub: "Connecter GitHub",
    askAdmin: "GitHub n'est pas connecté à Agora : demande à un admin de le connecter dans les Paramètres.",
    openOnGitHub: "Ouvrir sur GitHub",
    saveFailed: "Enregistrement impossible.",
    deleteProject: "Supprimer le projet",
    deleteTitle: (name: string) => `Supprimer « ${name} » ?`,
    deleteBody: "Ses discussions, leurs messages et ses données sont supprimés pour tous les membres. Ses sessions de code restent. Impossible de revenir en arrière.",
    delete: "Supprimer",
    deleteFailed: "Suppression impossible.",
  },
});

type ProjectPatch = Partial<Omit<ProjectInfo, "contextUpdatedAt" | "contextAuthor">> & { title?: string; description?: string; emoji?: string | null };

/** Saves fields of the project, then refreshes what shows them (the change is on screen: no toast). */
function useSaveProject(id: string) {
  const t = useT(messages);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ProjectPatch) => api(conversationPath(id), { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: conversationQuery(id).queryKey }),
        qc.invalidateQueries({ queryKey: conversationsQuery.queryKey }),
        qc.invalidateQueries({ queryKey: ["project-activity", id] }),
      ]),
    meta: { error: t.saveFailed },
  });
}

/**
 * Figma « Agora v3 · réglages », for a project: its identity, then its cards (the project's fields, the
 * context the bots read, its links, what its bots may do, its members), and deleting it at the bottom.
 * Everything is edited in place, row by row.
 */
export function ProjectSettings({ project }: { project: NamedConversation }) {
  const t = useT(messages);
  const { user } = useRouteContext({ from: "/app" });
  const { data: detail } = useQuery(conversationQuery(project.id));
  if (!detail?.project)
    return (
      <div className="grid flex-1 place-items-center">
        <Spinner />
      </div>
    );
  const info = detail.project;
  const canDelete = user.role === "admin" || detail.createdBy === user.id;
  return (
    <SettingsPage>
      <IdentityHeader
        media={
          <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-xl bg-muted text-3xl leading-none">
            {detail.emoji ?? <FolderIcon className="size-6 text-muted-foreground" />}
          </span>
        }
        name={project.name}
        line={detail.description || undefined}
      />
      <SettingsSection title={t.project}>
        <ProjectCard detail={detail} info={info} />
      </SettingsSection>
      <ContextSection projectId={detail.id} info={info} />
      <SettingsSection title={t.links}>
        <LinksCard projectId={detail.id} resources={info.resources} />
      </SettingsSection>
      <SettingsSection title={t.botAccess}>
        <BotAccessCard projectId={detail.id} info={info} />
      </SettingsSection>
      <SettingsSection title={t.members}>
        <SettingsCard>
          <ParticipantsRow detail={detail} kind="user" />
          <ParticipantsRow detail={detail} kind="agent" />
        </SettingsCard>
      </SettingsSection>
      {canDelete && (
        <SettingsCard>
          <DeleteRow projectId={detail.id} name={project.name} />
        </SettingsCard>
      )}
    </SettingsPage>
  );
}

/* ---------- the project's fields ---------- */

function ProjectCard({ detail, info }: { detail: ConversationDetail; info: ProjectInfo }) {
  const t = useT(messages);
  const statusLabel = useProjectStatusLabel();
  const save = useSaveProject(detail.id);
  const locale = useLocale();
  const [editing, setEditing] = useState<"title" | "description" | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [dueOpen, setDueOpen] = useState(false);
  const lead = detail.members.find((m) => m.id === info.leadId);
  const due = info.dueOn ? new Date(`${info.dueOn}T00:00`) : undefined;
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <>
      <SettingsCard>
        <SettingsItem label={t.name} value={detail.title ?? ""} disabled={save.isPending} onClick={() => setEditing("title")} />
        <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
          <PopoverTrigger render={<SettingsItem interactive label={t.emoji} value={detail.emoji ?? t.noEmoji} />} />
          <PopoverContent align="end" className="w-auto gap-2 p-2">
            <EmojiPicker
              autoFocus
              onPick={(emoji) => {
                setEmojiOpen(false);
                if (emoji !== detail.emoji) save.mutate({ emoji });
              }}
            />
            {detail.emoji && (
              <Button
                variant="ghost"
                onClick={() => {
                  setEmojiOpen(false);
                  save.mutate({ emoji: null });
                }}
              >
                {t.noEmoji}
              </Button>
            )}
          </PopoverContent>
        </Popover>
        <SettingsItem label={t.description} value={detail.description || t.noDescription} disabled={save.isPending} onClick={() => setEditing("description")} />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SettingsItem interactive label={t.status}>
                <ProjectStatusIcon status={info.status} />
                <span className="text-muted-foreground">{statusLabel[info.status]}</span>
              </SettingsItem>
            }
          />
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuGroup>
              <DropdownMenuRadioGroup value={info.status} onValueChange={(v) => v !== info.status && save.mutate({ status: v as ProjectStatus })}>
                {PROJECT_STATUSES.map((s) => (
                  <DropdownMenuRadioItem key={s} value={s}>
                    <ProjectStatusIcon status={s} />
                    {statusLabel[s]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SettingsItem interactive label={t.lead}>
                {lead && <PersonAvatar person={lead} className="size-5" />}
                <span className="truncate text-muted-foreground">{lead?.name ?? t.noLead}</span>
              </SettingsItem>
            }
          />
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuGroup>
              <DropdownMenuRadioGroup value={info.leadId ?? ""} onValueChange={(v) => v !== (info.leadId ?? "") && save.mutate({ leadId: (v as string) || null })}>
                <DropdownMenuRadioItem value="">
                  {t.noLead}
                </DropdownMenuRadioItem>
                {detail.members.map((m) => (
                  <DropdownMenuRadioItem key={m.id} value={m.id}>
                    <PersonAvatar person={m} className="size-4" />
                    {m.name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <RepoRow repo={info.repo} onSave={(repo) => save.mutate({ repo })} />
        <Popover open={dueOpen} onOpenChange={setDueOpen}>
          <PopoverTrigger
            render={
              <SettingsItem
                interactive
                label={t.dueOn}
                value={due ? new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(due) : t.noDueOn}
              />
            }
          />
          {/* Opened with the mouse, no ring on the month's arrow before a key is pressed. */}
          <PopoverContent align="end" initialFocus={(type) => type === "keyboard"} className="w-auto p-0">
            <Calendar
              mode="single"
              locale={locale === "fr" ? fr : enUS}
              selected={due}
              defaultMonth={due}
              onSelect={(day) => {
                if (!day) return;
                setDueOpen(false);
                save.mutate({ dueOn: `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}` });
              }}
            />
          </PopoverContent>
        </Popover>
      </SettingsCard>
      <TextDialog
        open={editing === "title"}
        onOpenChange={(o) => !o && setEditing(null)}
        title={t.name}
        placeholder={t.namePlaceholder}
        initial={detail.title ?? ""}
        max={80}
        required
        onSave={(title) => save.mutateAsync({ title })}
      />
      <TextDialog
        open={editing === "description"}
        onOpenChange={(o) => !o && setEditing(null)}
        title={t.description}
        placeholder={t.descriptionPlaceholder}
        initial={detail.description ?? ""}
        max={200}
        onSave={(description) => save.mutateAsync({ description })}
      />
    </>
  );
}

/** One text field in a dialog: the project's name or its description (the field starts from the saved value each time). */
function TextDialog({
  open,
  onOpenChange,
  ...form
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  placeholder: string;
  initial: string;
  max: number;
  required?: boolean;
  onSave: (value: string) => Promise<unknown>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <TextForm {...form} onDone={() => onOpenChange(false)} />}
    </Dialog>
  );
}

function TextForm({
  title,
  placeholder,
  initial,
  max,
  required,
  onSave,
  onDone,
}: {
  title: string;
  placeholder: string;
  initial: string;
  max: number;
  required?: boolean;
  onSave: (value: string) => Promise<unknown>;
  onDone: () => void;
}) {
  const t = useT(messages);
  const c = useT(common);
  const [value, setValue] = useState(initial);
  // The save it wraps reports its own failure: the dialog stays open, without a second toast.
  const save = useMutation({ mutationFn: () => (value.trim() === initial ? Promise.resolve() : onSave(value.trim())), onSuccess: onDone, meta: { error: false } });
  const valid = !required || !!value.trim();
  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !save.isPending) save.mutate();
        }}
      >
        <Input aria-label={title} autoFocus value={value} maxLength={max} placeholder={placeholder} onChange={(e) => setValue(e.target.value)} />
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" />}>{c.cancel}</DialogClose>
          <Button type="submit" disabled={!valid || save.isPending}>
            {t.save}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

/* ---------- context ---------- */

/** The context the bots read with every message: shown as Markdown, rewritten in place. */
function ContextSection({ projectId, info }: { projectId: string; info: ProjectInfo }) {
  const t = useT(messages);
  const c = useT(common);
  const [draft, setDraft] = useState<string | null>(null);
  const save = useSaveProject(projectId);
  const read = info.botAccess.context !== "none";
  return (
    <SettingsSection
      title={t.context}
      aside={read ? t.contextRead : t.contextHidden}
      action={
        draft === null && (
          <Button variant="ghost" size="sm" onClick={() => setDraft(info.context)}>
            {t.edit}
          </Button>
        )
      }
    >
      <ListCard>
        <CardContent className="flex flex-col gap-2 py-(--card-spacing)">
          {draft !== null ? (
            <>
              <Textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} className="min-h-48 font-mono text-xs" aria-label={t.context} />
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setDraft(null)}>
                  {c.cancel}
                </Button>
                <Button disabled={save.isPending} onClick={() => save.mutate({ context: draft }, { onSuccess: () => setDraft(null) })}>
                  {t.save}
                </Button>
              </div>
            </>
          ) : (
            <>
              {info.context ? <MessageText text={info.context} className="text-ui" /> : <p className="text-ui text-muted-foreground">{t.contextEmpty}</p>}
              {info.contextAuthor && info.contextUpdatedAt && (
                <span className="text-xs text-muted-foreground">{t.contextEdited(info.contextAuthor.name, listTime(new Date(info.contextUpdatedAt)))}</span>
              )}
            </>
          )}
        </CardContent>
      </ListCard>
    </SettingsSection>
  );
}

/* ---------- links ---------- */

/** A link's logo: its brand (logo.dev or the app's marks), else its site's favicon, else a link icon. */
function ResourceLogo({ url }: { url: string }) {
  const domain = resourceDomain(url);
  const [failed, setFailed] = useState(false);
  const icon = <LinkIcon className="size-4 text-muted-foreground" />;
  if (!domain) return icon;
  const favicon = failed ? icon : <img src={`/api/integrations/favicon?domain=${encodeURIComponent(domain)}`} alt="" onError={() => setFailed(true)} className="size-4 rounded-sm" />;
  return <BrandLogo domain={domain} fallback={favicon} className="size-4" />;
}

function LinksCard({ projectId, resources }: { projectId: string; resources: ProjectResource[] }) {
  const t = useT(messages);
  const save = useSaveProject(projectId);
  const [adding, setAdding] = useState(false);
  return (
    <>
      <SettingsCard>
        {resources.map((r, i) => {
          const name = r.label || resourceDomain(r.url) || r.url;
          return (
            <SettingsItem key={`${r.url}-${i}`} media={<ResourceLogo url={r.url} />} label={name} value={r.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}>
              <Button variant="ghost" size="icon-xs" nativeButton={false} render={<a href={r.url} target="_blank" rel="noreferrer" aria-label={t.open(name)} />}>
                <ExternalLinkIcon />
              </Button>
              <Button variant="ghost" size="icon-xs" aria-label={t.remove(name)} disabled={save.isPending} onClick={() => save.mutate({ resources: resources.filter((_, j) => j !== i) })}>
                <CloseIcon />
              </Button>
            </SettingsItem>
          );
        })}
        <SettingsItem label={t.addLink} onClick={() => setAdding(true)} />
      </SettingsCard>
      <Dialog open={adding} onOpenChange={setAdding}>
        {adding && <ResourceForm onDone={() => setAdding(false)} onAdd={(r) => save.mutateAsync({ resources: [...resources, r] })} />}
      </Dialog>
    </>
  );
}

function ResourceForm({ onAdd, onDone }: { onAdd: (r: ProjectResource) => Promise<unknown>; onDone: () => void }) {
  const t = useT(messages);
  const c = useT(common);
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const full = /^https?:\/\//.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
  const valid = !!url.trim() && !!resourceDomain(full);
  const add = useMutation({ mutationFn: () => onAdd({ url: full, label: label.trim() }), onSuccess: onDone, meta: { error: t.saveFailed } });
  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{t.addLink}</DialogTitle>
      </DialogHeader>
      <form
        id="project-resource"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !add.isPending) add.mutate();
        }}
      >
        <FieldGroup>
          <Field>
            <FormLabel htmlFor="resource-url" required>
              {t.url}
            </FormLabel>
            <Input id="resource-url" autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/…" />
          </Field>
          <Field>
            <FormLabel htmlFor="resource-label">{t.label}</FormLabel>
            <Input id="resource-label" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} />
          </Field>
        </FieldGroup>
      </form>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>{c.cancel}</DialogClose>
        <Button type="submit" form="project-resource" disabled={!valid || add.isPending}>
          {t.save}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

/* ---------- bot access ---------- */

function BotAccessCard({ projectId, info }: { projectId: string; info: ProjectInfo }) {
  const t = useT(messages);
  const save = useSaveProject(projectId);
  const access = t.access;
  return (
    <SettingsCard>
      {(Object.keys(PROJECT_BOT_ACCESS_OPTIONS) as (keyof ProjectBotAccess)[]).map((key) => {
        const labels = access[key] as Record<string, string>;
        return (
          <DropdownMenu key={key}>
            <DropdownMenuTrigger render={<SettingsItem interactive label={access[key].label} value={labels[info.botAccess[key]]} />} />
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuGroup>
                <DropdownMenuRadioGroup
                  value={info.botAccess[key]}
                  onValueChange={(v) => v !== info.botAccess[key] && save.mutate({ botAccess: { ...info.botAccess, [key]: v } })}
                >
                  {(PROJECT_BOT_ACCESS_OPTIONS[key] as string[]).map((v) => (
                    <DropdownMenuRadioItem key={v} value={v}>
                      {labels[v]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        );
      })}
    </SettingsCard>
  );
}

/* ---------- members ---------- */

type Candidate = { id: string; name: string; mark: ReactNode };

/**
 * The project's people or bots: one row showing who is in (faces, then the name or the count), opening a
 * searchable list where each one is ticked in or out. Joining or leaving the project also joins or leaves
 * its discussions (the API does it). Removing asks first; only the project's creator or an admin may.
 */
function ParticipantsRow({ detail, kind }: { detail: ConversationDetail; kind: "user" | "agent" }) {
  const t = useT(messages);
  const qc = useQueryClient();
  const { user } = useRouteContext({ from: "/app" });
  const [open, setOpen] = useState(false);
  const botsQ = useQuery({ ...agentsQuery, enabled: open && kind === "agent" });
  const peopleQ = useQuery({ ...usersQuery, enabled: open && kind === "user" });
  const list: { data?: (AgentSummary | Person)[]; isPending: boolean; isError: boolean } = kind === "agent" ? botsQ : peopleQ;
  const canRemove = detail.createdBy === user.id || user.role === "admin";
  const asCandidate = (x: AgentSummary | Person): Candidate =>
    kind === "agent"
      ? { id: x.id, name: x.name, mark: <AgentAvatar agent={x as AgentSummary} className="size-5" /> }
      : { id: x.id, name: x.name, mark: <PersonAvatar person={x as Person} className="size-5" /> };
  const current: Candidate[] = (kind === "agent" ? detail.agents : detail.members).map(asCandidate);
  const others: Candidate[] = (list.data ?? [])
    .filter((x) => !current.some((m) => m.id === x.id) && !(kind === "agent" && (x as AgentSummary).onboarding))
    .map(asCandidate);
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: conversationQuery(detail.id).queryKey }),
      qc.invalidateQueries({ queryKey: conversationsQuery.queryKey }),
      qc.invalidateQueries({ queryKey: ["project-activity", detail.id] }),
    ]);
  const add = useMutation({
    mutationFn: (id: string) =>
      api(conversationPath(detail.id, "/members"), { method: "POST", body: JSON.stringify(kind === "agent" ? { agentIds: [id] } : { userIds: [id] }) }),
    onSuccess: refresh,
    meta: { error: t.addFailed },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(conversationPath(detail.id, `/members/${kind}/${encodeURIComponent(id)}`), { method: "DELETE" }),
    onSuccess: refresh,
    meta: { error: t.removeFailed },
  });
  const busy = add.isPending || remove.isPending;
  const pending = add.isPending ? add.variables : remove.isPending ? remove.variables : null;
  const toggle = async (m: Candidate, inProject: boolean) => {
    if (busy) return;
    if (!inProject) return add.mutate(m.id);
    setOpen(false);
    if (await confirmAction({ title: t.removeTitle(m.name), description: kind === "agent" ? t.removeBotBody : t.removeBody, action: t.removeAction }))
      remove.mutate(m.id);
  };
  const row = (m: Candidate, inProject: boolean) => (
    <CommandItem
      key={m.id}
      value={m.id}
      keywords={[m.name]}
      data-checked={inProject}
      disabled={inProject && (!canRemove || m.id === user.id)}
      onSelect={() => void toggle(m, inProject)}
    >
      {m.mark}
      <span className="truncate">{m.name}</span>
      {pending === m.id && <Spinner className="ml-auto" />}
    </CommandItem>
  );
  const summary =
    current.length === 0 ? (kind === "agent" ? t.addBot : t.addMember) : current.length === 1 ? current[0]!.name : kind === "agent" ? t.botCount(current.length) : t.memberCount(current.length);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <SettingsItem interactive label={kind === "agent" ? t.bots : t.people}>
            {current.length > 0 && (
              <span className="flex shrink-0 -space-x-1">
                {current.slice(0, 3).map((m) => (
                  <span key={m.id} className="flex rounded-full ring-2 ring-background [&>*]:size-4!">
                    {m.mark}
                  </span>
                ))}
              </span>
            )}
            <span className="truncate text-muted-foreground">{summary}</span>
          </SettingsItem>
        }
      />
      <PopoverContent align="end" className="w-64 p-0">
        {/* Filter on the name only: the value holds the id, which must not match. */}
        <Command filter={(_, search, keywords) => (keywords?.some((k) => k.toLowerCase().includes(search.trim().toLowerCase())) ? 1 : 0)}>
          <CommandInput placeholder={kind === "agent" ? t.findBot : t.findMember} />
          <CommandList>
            <CommandEmpty>{list.isPending ? <Spinner className="mx-auto" /> : list.isError ? t.listUnavailable : t.nobodyMatches}</CommandEmpty>
            {current.length > 0 && <CommandGroup>{current.map((m) => row(m, true))}</CommandGroup>}
            {others.length > 0 && <CommandGroup>{others.map((m) => row(m, false))}</CommandGroup>}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/* ---------- repository ---------- */

/** GitHub integration: connected or not, and the repositories its token reaches. */
const githubReposQuery = { queryKey: ["github", "repos"], queryFn: () => api<{ connected: boolean; repos: CodeRepo[] }>("/github/repos") };

const GITHUB = "https://github.com/";
const REPO = /^[\w.-]+\/[\w.-]+$/;

function RepoLogo() {
  return <BrandLogo domain="github.com" fallback={<BranchIcon />} className="size-4 dark:invert" />;
}

/**
 * The repository, picked among those the GitHub integration reaches (Settings › Integrations). Without
 * it, the row offers to connect GitHub. It also opens the repository on GitHub, or clears it.
 */
function RepoRow({ repo, onSave }: { repo: string | null; onSave: (repo: string | null) => void }) {
  const t = useT(messages);
  const { user } = useRouteContext({ from: "/app" });
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { data, isPending, isError } = useQuery({ ...githubReposQuery, enabled: open });
  const connected = data?.connected ?? true;
  // A repository typed in full that the list doesn't hold (another owner's, or one the token doesn't list).
  const typed = search.trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$|\/$/g, "");
  const custom = connected && REPO.test(typed) && typed !== repo && !data?.repos.some((r) => r.repo === typed) ? typed : null;
  const choose = (next: string | null) => {
    setOpen(false);
    setSearch("");
    if (next !== repo) onSave(next);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setSearch("");
      }}
    >
      <PopoverTrigger
        render={
          <SettingsItem interactive label={t.repo}>
            {repo && <RepoLogo />}
            <span className="truncate text-muted-foreground">{repo ?? t.noRepo}</span>
          </SettingsItem>
        }
      />
      <PopoverContent align="end" className="w-72 p-0">
        <Command>
          <CommandInput placeholder={t.findRepo} value={search} onValueChange={setSearch} />
          <CommandList>
            <CommandEmpty>{isPending ? <Spinner className="mx-auto" /> : isError ? t.listUnavailable : connected ? t.noRepos : t.githubOff}</CommandEmpty>
            {!isPending && !connected && (
              <CommandGroup forceMount>
                {user.role === "admin" ? (
                  <CommandItem
                    forceMount
                    value="__connect"
                    onSelect={() => {
                      setOpen(false);
                      openSettings("integrations");
                    }}
                  >
                    <RepoLogo />
                    {t.connectGitHub}
                  </CommandItem>
                ) : (
                  <p className="px-2 py-1.5 text-sm text-muted-foreground">{t.askAdmin}</p>
                )}
              </CommandGroup>
            )}
            {custom && (
              <CommandGroup>
                <CommandItem value={custom} onSelect={() => choose(custom)}>
                  <RepoLogo />
                  {t.useRepo(custom)}
                </CommandItem>
              </CommandGroup>
            )}
            {!!data?.repos.length && (
              <CommandGroup heading="GitHub">
                {data.repos.map((r) => (
                  <CommandItem key={r.repo} value={r.repo} data-checked={r.repo === repo} onSelect={() => choose(r.repo)}>
                    <RepoLogo />
                    <span className="truncate">{r.repo}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {repo && (
              <>
                <CommandSeparator alwaysRender />
                <CommandGroup forceMount>
                  <CommandItem forceMount value="__open" onSelect={() => (setOpen(false), window.open(GITHUB + repo, "_blank", "noreferrer"))}>
                    <ExternalLinkIcon />
                    {t.openOnGitHub}
                  </CommandItem>
                  <CommandItem forceMount value="__none" onSelect={() => choose(null)}>
                    <CloseIcon />
                    {t.clearRepo}
                  </CommandItem>
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/* ---------- delete ---------- */

/** Deleting the project and its discussions, after a confirmation; its tabs close, its page goes home. */
function DeleteRow({ projectId, name }: { projectId: string; name: string }) {
  const t = useT(messages);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const remove = useMutation({
    mutationFn: () => api(conversationPath(projectId), { method: "DELETE" }),
    onSuccess: async () => {
      const discussions = (qc.getQueryData(conversationsQuery.queryKey) ?? []).filter((c) => c.parentId === projectId).map((c) => c.id);
      await qc.invalidateQueries({ queryKey: conversationsQuery.queryKey });
      for (const id of discussions) closeTab(tabPath.conversation(id));
      closeOrGoHome(tabPath.project(projectId), () => navigate({ to: "/" }));
    },
    meta: { error: t.deleteFailed },
  });
  return (
    <SettingsItem
      label={t.deleteProject}
      tone="destructive"
      disabled={remove.isPending}
      onClick={async () => (await confirmAction({ title: t.deleteTitle(name), description: t.deleteBody, action: t.delete })) && remove.mutate()}
    />
  );
}
