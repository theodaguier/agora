import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { confirmAction } from "@/lib/confirm";
import { FormLabel } from "@/components/FormLabel";
import { BuildingIcon, KeyIcon, LockIcon, TerminalIcon, UsersIcon } from "@/components/icons";
import { PersonAvatar } from "@/components/ConversationAvatar";
import { PeoplePicker } from "@/components/NewProjectDialog";
import { Button } from "@/components/ui/button";
import { PaneGroup, paneRow, RowText } from "@/components/TwoPane";
import { IdentityHeader, SettingsCard, SettingsItem, SettingsPage } from "@/components/settings/parts";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { AgentTargets } from "@/components/marketplace/AgentTargets";
import { Field, FieldDescription, FieldGroup } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, type AdminAgent } from "@/lib/api";
import { usersQuery } from "@/lib/queries";
import { useRouteContext } from "@tanstack/react-router";
import { defineMessages, useT } from "@/i18n";
import { common } from "@agora/core/i18n";
import { ErrorText, LoadError, Loading, useRestartNeeded } from "./ui";

/**
 * Anyone's, admin or not. `mine`: the viewer's own, shared with everyone (`shared`), with some people
 * by name (`sharedWith`) or with nobody; otherwise a colleague's secret shared with the viewer
 * (`owner`), its value never sent. `instance`: an admin's, which every new agent also gets.
 */
type Secret = {
  key: string;
  preview: string | null;
  description: string;
  instance: boolean;
  agents: string[];
  mine: boolean;
  shared: boolean;
  sharedWith: string[];
  owner?: { id: string; name: string };
};

/**
 * An agent the viewer can give a secret to (every agent for an admin, the ones they use otherwise).
 * `main`: the instance's own agent, which only gets admins' secrets.
 */
type SecretAgent = Pick<AdminAgent, "id" | "name" | "avatarShape" | "avatarColor"> & { main: boolean };

/** Who a secret is shared with: nobody, chosen colleagues, or the whole organization. */
type ShareMode = "private" | "people" | "org";
const SHARE_ICONS: Record<ShareMode, typeof LockIcon> = { private: LockIcon, people: UsersIcon, org: BuildingIcon };
const shareModeOf = (s?: Secret): ShareMode => (s?.shared ? "org" : s?.sharedWith.length ? "people" : "private");

const vaultQuery = { queryKey: ["secrets"], queryFn: () => api<{ secrets: Secret[]; agents: SecretAgent[] }>("/secrets") };

/** Same rule as the api: a shell variable name. */
const KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

const messages = defineMessages({
  en: {
    title: "Technical secrets",
    text: "The API keys and tokens your agents use. Their values stay hidden.",
    add: "Add",
    listTitle: "Secrets",
    emptyTitle: "No secrets",
    emptyText: "Add an API key or a token so agents can use it.",
    all: "All agents",
    none: "No agents",
    some: (n: number, total: number) => `${n} of ${total} agents`,
    edit: "Edit",
    more: (key: string) => `More actions for ${key}`,
    removeTitle: (key: string) => `Delete ${key}?`,
    removeText: "It's removed from every agent. Those that use it will stop working until it's added back.",
    newTitle: "New secret",
    editTitle: (key: string) => `Edit ${key}`,
    dialogText: "New agents also get it.",
    dialogMine: "Only the agents you tick get it.",
    name: "Name",
    nameHelp: "Uppercase, digits and _. Paste a KEY=value line to fill both fields.",
    nameInvalid: "Letters, digits and _ only, not starting with a digit.",
    nameTaken: "This name is already in the vault: edit it instead.",
    value: "Value",
    newValue: "New value",
    keepValue: (preview: string) => `Leave empty to keep the current value (${preview}).`,
    show: "Show",
    hide: "Hide",
    agents: "Agents",
    agentsHelp: "Only these agents can read it.",
    main: "Always included",
    allOn: "Give to all agents",
    allOff: "Remove from all agents",
    list: "List",
    developer: "Developer",
    devHelp: "Your secrets as plain text, values in clear. New names go to every agent, a line you delete is removed everywhere. Colleagues' secrets aren't here.",
    share: "Sharing",
    shareModes: { private: "Only me", people: "Some colleagues", org: "The whole organization" } as Record<ShareMode, string>,
    privateHint: "Nobody else sees it.",
    shareHint: "They see it and can give it to the agents they use, never seeing its value.",
    colleagues: "Colleagues",
    colleaguesPlaceholder: "Add colleagues",
    nobody: "Nobody else to add.",
    shared: "shared",
    sharedBy: (name: string) => `Shared by ${name}`,
    theirsText: (name: string) => `Only ${name} sees its value and can change or delete it. You choose which of your agents get it.`,
    devLabel: "Instance .env",
    reset: "Reset",
    unchanged: "No changes.",
    applied: (a: number, u: number, r: number) =>
      [a && `${a} added`, u && `${u} updated`, r && `${r} deleted`].filter(Boolean).join(", ") + ".",
    removeManyTitle: (n: number) => `Delete ${n} credential${n > 1 ? "s" : ""}?`,
    removeManyText: (keys: string) => `${keys} will be removed from the .env of the instance and of every agent.`,
  },
  fr: {
    title: "Secrets techniques",
    text: "Les clés d'API et jetons dont tes agents se servent. Leur valeur reste masquée.",
    add: "Ajouter",
    listTitle: "Secrets",
    emptyTitle: "Aucun secret",
    emptyText: "Ajoute une clé d'API ou un jeton pour que les agents puissent s'en servir.",
    all: "Tous les agents",
    none: "Aucun agent",
    some: (n: number, total: number) => `${n} agent${n > 1 ? "s" : ""} sur ${total}`,
    edit: "Modifier",
    more: (key: string) => `Plus d'actions pour ${key}`,
    removeTitle: (key: string) => `Supprimer ${key} ?`,
    removeText: "Il est retiré de tous les agents. Ceux qui s'en servent ne fonctionneront plus tant qu'il n'est pas rajouté.",
    newTitle: "Nouveau secret",
    editTitle: (key: string) => `Modifier ${key}`,
    dialogText: "Les nouveaux agents le reçoivent aussi.",
    dialogMine: "Seuls les agents que tu coches le reçoivent.",
    name: "Nom",
    nameHelp: "Majuscules, chiffres et _. Colle une ligne CLE=valeur pour remplir les deux champs.",
    nameInvalid: "Lettres, chiffres et _ uniquement, sans chiffre au début.",
    nameTaken: "Ce nom est déjà dans le coffre : modifie-le plutôt.",
    value: "Valeur",
    newValue: "Nouvelle valeur",
    keepValue: (preview: string) => `Laisse vide pour garder la valeur actuelle (${preview}).`,
    show: "Afficher",
    hide: "Masquer",
    agents: "Agents",
    agentsHelp: "Seuls ces agents peuvent le lire.",
    main: "Toujours inclus",
    allOn: "Donner à tous les agents",
    allOff: "Retirer à tous les agents",
    list: "Liste",
    developer: "Développeur",
    devHelp: "Tes secrets en texte brut, valeurs en clair. Un nouveau nom va à tous les agents, une ligne supprimée est retirée partout. Ceux de tes collègues n'y sont pas.",
    share: "Partage",
    shareModes: { private: "Moi seulement", people: "Des collègues", org: "Toute l'organisation" },
    privateHint: "Personne d'autre ne le voit.",
    shareHint: "Ils le voient et peuvent le donner aux agents qu'ils utilisent, sans jamais voir sa valeur.",
    colleagues: "Collègues",
    colleaguesPlaceholder: "Ajouter des collègues",
    nobody: "Personne d'autre à ajouter.",
    shared: "partagé",
    sharedBy: (name: string) => `Partagé par ${name}`,
    theirsText: (name: string) => `Seul·e ${name} voit sa valeur, la modifie ou le supprime. Tu choisis lesquels de tes agents le reçoivent.`,
    devLabel: ".env de l'instance",
    reset: "Réinitialiser",
    unchanged: "Aucun changement.",
    applied: (a: number, u: number, r: number) =>
      [a && `${a} ajouté${a > 1 ? "s" : ""}`, u && `${u} modifié${u > 1 ? "s" : ""}`, r && `${r} supprimé${r > 1 ? "s" : ""}`].filter(Boolean).join(", ") + ".",
    removeManyTitle: (n: number) => `Supprimer ${n} credential${n > 1 ? "s" : ""} ?`,
    removeManyText: (keys: string) => `${keys} ${keys.includes(",") ? "seront retirés" : "sera retiré"} du .env de l'instance et de tous les agents.`,
  },
});

export const technicalSecrets = messages;

/** What the Coffre-fort's `?open=` holds for the technical secrets: `secret:<KEY>`, `secret:new`, `secret:env` (the developer view). */
export const SECRET_NEW = "secret:new";
export const SECRET_ENV = "secret:env";
export const secretId = (key: string) => `secret:${key}`;

/**
 * The technical secrets, a group of the Coffre-fort's list: one row per secret, its masked value and
 * who may read it, then, for an admin, the instance's .env as text.
 */
export function TechnicalSecretsGroup({ selected, onSelect }: { selected: string | undefined; onSelect: (id: string) => void }) {
  const t = useT(messages);
  const { data, isPending, error } = useQuery(vaultQuery);
  const secrets = data?.secrets;
  const summary = secretSummary(t, data?.agents ?? []);
  const isAdmin = useRouteContext({ from: "/app" }).user.role === "admin";
  return (
    <PaneGroup label={t.title} count={secrets?.length}>
      {isPending ? (
        <Loading />
      ) : error ? (
        <div className="px-2">
          <LoadError error={error} />
        </div>
      ) : (
        secrets?.map((s) => (
          <button key={s.key} type="button" aria-current={selected === secretId(s.key) || undefined} className={paneRow(selected === secretId(s.key))} onClick={() => onSelect(secretId(s.key))}>
            <RowIcon>
              <KeyIcon />
            </RowIcon>
            <RowText title={<span className="font-mono text-xs">{s.key}</span>} preview={[s.mine ? s.preview : s.owner?.name, s.mine && (s.shared || s.sharedWith.length > 0) && t.shared, summary(s)].filter(Boolean).join(", ")} />
          </button>
        ))
      )}
      {isAdmin && (
        <button type="button" aria-current={selected === SECRET_ENV || undefined} className={paneRow(selected === SECRET_ENV)} onClick={() => onSelect(SECRET_ENV)}>
          <RowIcon>
            <TerminalIcon />
          </RowIcon>
          <RowText title={t.devLabel} preview={t.developer} />
        </button>
      )}
    </PaneGroup>
  );
}

/** A row's icon in a small muted tile. */
function RowIcon({ children }: { children: ReactNode }) {
  return <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground [&_svg]:size-3.5">{children}</span>;
}

/** Which of the viewer's agents may read a secret: all, none, or some of them. */
function secretSummary(t: (typeof messages)["en"], agents: SecretAgent[]) {
  return (s: Secret) => {
    const granted = new Set(s.agents);
    // The main agent only ever gets an admin's secrets (in the instance .env).
    const choosable = agents.filter((a) => s.instance || !a.main);
    const n = choosable.filter((a) => granted.has(a.id) || (a.main && s.instance)).length;
    return n === 0 ? t.none : n === choosable.length ? t.all : t.some(n, choosable.length);
  };
}

/**
 * The right pane for a technical secret (`id` from the list): a new one, one to edit, or the
 * instance's .env as text (admins). An admin's save flags the gateway restart; a member's restarts it
 * on its own (api).
 */
export function TechnicalSecretPane({ id, onSelect }: { id: string; onSelect: (id: string | undefined) => void }) {
  const { data, isPending } = useQuery(vaultQuery);
  const isAdmin = useRouteContext({ from: "/app" }).user.role === "admin";
  if (id === SECRET_ENV) return isAdmin ? <DeveloperView /> : null;
  if (isPending) return null;
  const secrets = data?.secrets;
  const agents = data?.agents ?? [];
  const secret = id === SECRET_NEW ? undefined : secrets?.find((s) => secretId(s.key) === id);
  if (id !== SECRET_NEW && !secret) return null;
  return (
    <SecretPane
      key={id}
      secret={secret}
      taken={(key) => !!secrets?.some((s) => s.key === key)}
      agents={agents}
      onSaved={(key) => onSelect(secretId(key))}
      onRemoved={() => onSelect(undefined)}
      onCancel={() => onSelect(undefined)}
    />
  );
}

function SecretPane({
  secret,
  taken,
  agents,
  onSaved,
  onRemoved,
  onCancel,
}: {
  secret?: Secret;
  taken: (key: string) => boolean;
  agents: SecretAgent[];
  onSaved: (key: string) => void;
  onRemoved: () => void;
  onCancel: () => void;
}) {
  const t = useT(messages);
  const c = useT(common);
  const qc = useQueryClient();
  const { user } = useRouteContext({ from: "/app" });
  const isAdmin = user.role === "admin";
  const flagAdminRestart = useRestartNeeded();
  // Only an admin restarts the gateway from the banner; a member's change restarts it on its own.
  const flagRestart = () => isAdmin && flagAdminRestart();
  const [key, setKey] = useState(secret?.key ?? "");
  const [value, setValue] = useState("");
  const [shown, setShown] = useState(false);
  // An admin's secret also goes in the instance .env, which the main agent reads: it always has it.
  // A member's never does: the main agent can't get it.
  const instance = secret ? secret.instance : isAdmin;
  const initialPicked = () => {
    const granted = secret && new Set(secret.agents);
    return agents.filter((a) => !a.main && (granted ? granted.has(a.id) : true)).map((a) => a.id);
  };
  const [picked, setPicked] = useState(initialPicked);
  const theirs = secret && !secret.mine ? secret.owner : undefined;
  const [mode, setMode] = useState<ShareMode>(() => shareModeOf(secret));
  const [sharedWith, setSharedWith] = useState<string[]>(secret?.sharedWith ?? []);
  const { data: people = [] } = useQuery({ ...usersQuery, enabled: !theirs });
  const colleagues = people.filter((p) => p.id !== user.id);
  const targets = agents.filter((a) => instance || !a.main).map((a) => ({ ...a, hermesProfile: a.main ? "default" : "" }));
  const save = useMutation({
    mutationFn: () =>
      api(`/secrets/${encodeURIComponent(key)}`, {
        method: "PUT",
        body: JSON.stringify({
          ...(value && { value }),
          agentIds: picked,
          ...(!theirs && { shared: mode === "org", sharedWith: mode === "people" ? sharedWith : [] }),
        }),
      }),
    onSuccess: async () => {
      flagRestart();
      setValue("");
      await qc.invalidateQueries({ queryKey: vaultQuery.queryKey });
      onSaved(key);
    },
    // An edited secret stays on screen: the toast says it was written.
    meta: { error: false, success: secret ? c.saved : undefined },
  });
  const remove = useMutation({
    mutationFn: () => api(`/secrets/${encodeURIComponent(secret!.key)}`, { method: "DELETE" }),
    onSuccess: () => {
      flagRestart();
      onRemoved();
    },
    onSettled: () => qc.invalidateQueries({ queryKey: vaultQuery.queryKey }),
  });

  const nameError = key && !KEY.test(key) ? t.nameInvalid : !secret && taken(key) ? t.nameTaken : null;
  const valid = !!key && !nameError && (secret ? true : !!value) && !(mode === "people" && !sharedWith.length);
  const dirty =
    !secret ||
    !!value ||
    picked.join() !== initialPicked().join() ||
    mode !== shareModeOf(secret) ||
    (mode === "people" && [...sharedWith].sort().join() !== [...secret.sharedWith].sort().join());

  return (
    <SettingsPage>
      <IdentityHeader
        media={
          <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-6">
            <KeyIcon />
          </span>
        }
        name={secret ? <span className="font-mono">{secret.key}</span> : t.newTitle}
        line={theirs ? t.sharedBy(theirs.name) : instance ? t.dialogText : t.dialogMine}
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) save.mutate();
        }}
      >
        <Card>
          <CardContent>
            <FieldGroup>
              {!secret && (
                <Field data-invalid={!!nameError}>
                  <FormLabel htmlFor="vault-key" required>
                    {t.name}
                  </FormLabel>
                  <Input
                    id="vault-key"
                    autoComplete="off"
                    spellCheck={false}
                    autoFocus
                    aria-invalid={!!nameError}
                    value={key}
                    onChange={(e) => setKey(e.target.value.toUpperCase())}
                    onPaste={(e) => {
                      // A whole KEY=value line from a .env fills both fields.
                      const line = e.clipboardData.getData("text").trim().replace(/^export\s+/, "");
                      const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
                      if (!m) return;
                      e.preventDefault();
                      setKey(m[1]!.toUpperCase());
                      setValue(m[2]!.replace(/^(["'])(.*)\1$/, "$2"));
                    }}
                  />
                  <FieldDescription>{nameError ?? t.nameHelp}</FieldDescription>
                </Field>
              )}
              {theirs && <FieldDescription>{t.theirsText(theirs.name)}</FieldDescription>}
              {!theirs && (
                <Field>
                  <FormLabel htmlFor="vault-value" required={!secret}>
                    {secret ? t.newValue : t.value}
                  </FormLabel>
                  <InputGroup>
                    <InputGroupInput
                      id="vault-value"
                      type={shown ? "text" : "password"}
                      autoComplete="new-password"
                      spellCheck={false}
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                    />
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton size="sm" onClick={() => setShown((s) => !s)}>
                        {shown ? t.hide : t.show}
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                  {secret?.preview && <FieldDescription>{t.keepValue(secret.preview)}</FieldDescription>}
                </Field>
              )}
              {targets.length > 0 && (
                <AgentTargets
                  legend={t.agents}
                  hint={t.agentsHelp}
                  value={picked}
                  onChange={setPicked}
                  agents={targets}
                  locked={targets.filter((a) => a.main).map((a) => a.id)}
                  lockedLabel={t.main}
                />
              )}
              {!theirs && (
                <Field>
                  <FormLabel htmlFor="vault-shared">{t.share}</FormLabel>
                  <Select
                    items={(Object.keys(SHARE_ICONS) as ShareMode[]).map((m) => ({ value: m, label: t.shareModes[m] }))}
                    value={mode}
                    onValueChange={(m) => m && setMode(m as ShareMode)}
                  >
                    <SelectTrigger id="vault-shared" className="w-full">
                      <SelectValue>
                        {(m: ShareMode) => {
                          const Icon = SHARE_ICONS[m];
                          return (
                            <>
                              <Icon />
                              {t.shareModes[m]}
                            </>
                          );
                        }}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent alignItemWithTrigger={false} align="start">
                      {(Object.keys(SHARE_ICONS) as ShareMode[]).map((m) => {
                        const Icon = SHARE_ICONS[m];
                        return (
                          <SelectItem key={m} value={m}>
                            <Icon />
                            {t.shareModes[m]}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  <FieldDescription>{mode === "private" ? t.privateHint : t.shareHint}</FieldDescription>
                </Field>
              )}
              {!theirs && mode === "people" && (
                <PeoplePicker
                  id="vault-shared-with"
                  label={t.colleagues}
                  placeholder={t.colleaguesPlaceholder}
                  empty={t.nobody}
                  items={colleagues.map((p) => ({ id: p.id, name: p.name, mark: <PersonAvatar person={p} className="size-4" /> }))}
                  value={sharedWith}
                  onChange={setSharedWith}
                />
              )}
              <ErrorText error={save.error} />
            </FieldGroup>
          </CardContent>
          {dirty && (
            <CardFooter className="justify-end gap-2">
              {!secret && (
                <Button type="button" variant="outline" onClick={onCancel}>
                  {c.cancel}
                </Button>
              )}
              <Button type="submit" disabled={!valid || save.isPending}>
                {save.isPending ? c.saving : c.save}
              </Button>
            </CardFooter>
          )}
        </Card>
      </form>
      {secret && !theirs && (
        <SettingsCard>
          <SettingsItem
            label={c.delete}
            tone="destructive"
            disabled={remove.isPending}
            onClick={async () => (await confirmAction({ title: t.removeTitle(secret.key), description: t.removeText, action: c.delete })) && remove.mutate()}
          />
        </SettingsCard>
      )}
    </SettingsPage>
  );
}

type RawResult = { added: string[]; updated: string[]; removed: string[] };

/** Names defined in a .env text, as the api reads them. */
const names = (text: string) =>
  new Set(
    text
      .split(/\r?\n/)
      .map((l) => /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(l)?.[1])
      .filter((k): k is string => !!k),
  );

/** The instance .env as text: paste a whole file, edit, save. */
function DeveloperView() {
  const t = useT(messages);
  const c = useT(common);
  const qc = useQueryClient();
  const flagRestart = useRestartNeeded();
  // Values in clear: never kept in the cache once the view is gone.
  const raw = useQuery({
    queryKey: ["hermes", "vault", "raw"],
    queryFn: () => api<{ text: string }>("/admin/hermes/vault/raw"),
    gcTime: 0,
    staleTime: 0,
  });
  const [draft, setDraft] = useState<string | null>(null);
  const original = raw.data?.text ?? "";
  const text = draft ?? original;
  const save = useMutation({
    mutationFn: () => api<RawResult>("/admin/hermes/vault/raw", { method: "PUT", body: JSON.stringify({ text }) }),
    onSuccess: async (r) => {
      if (r.added.length + r.updated.length + r.removed.length) flagRestart();
      await qc.invalidateQueries({ queryKey: vaultQuery.queryKey });
      setDraft(null);
    },
    meta: {
      success: (r: RawResult) =>
        r.added.length + r.updated.length + r.removed.length ? t.applied(r.added.length, r.updated.length, r.removed.length) : t.unchanged,
    },
  });

  const submit = async () => {
    const kept = names(text);
    const gone = [...names(original)].filter((k) => !kept.has(k));
    if (gone.length && !(await confirmAction({ title: t.removeManyTitle(gone.length), description: t.removeManyText(gone.join(", ")), action: c.delete }))) return;
    save.mutate();
  };
  const dirty = draft !== null && draft !== original;

  return (
    <SettingsPage>
      <IdentityHeader
        media={
          <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-6">
            <TerminalIcon />
          </span>
        }
        name={t.devLabel}
        line={t.text}
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Card>
          <CardHeader>
            <CardTitle>
              <label htmlFor="vault-raw">{t.devLabel}</label>
            </CardTitle>
            <CardDescription>{t.devHelp}</CardDescription>
          </CardHeader>
          <CardContent>
            {raw.isPending ? (
              <Loading />
            ) : raw.error ? (
              <LoadError error={raw.error} />
            ) : (
              <Textarea
                id="vault-raw"
                rows={12}
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="off"
                wrap="off"
                placeholder="OPENAI_API_KEY=sk-…"
                value={text}
                onChange={(e) => setDraft(e.target.value)}
              />
            )}
          </CardContent>
          {/* Saved on demand: the buttons only show once the text changed. */}
          {dirty && (
            <CardFooter className="justify-end">
              <Button type="button" variant="outline" disabled={save.isPending} onClick={() => setDraft(null)}>
                {t.reset}
              </Button>
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? c.saving : c.save}
              </Button>
            </CardFooter>
          )}
        </Card>
      </form>
    </SettingsPage>
  );
}
