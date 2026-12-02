import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { confirmAction } from "@/lib/confirm";
import { FormLabel } from "@/components/FormLabel";
import { KeyIcon, TerminalIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { PaneGroup, paneRow, RowText } from "@/components/TwoPane";
import { IdentityHeader, SettingsCard, SettingsItem, SettingsPage } from "@/components/settings/parts";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { AgentTargets } from "@/components/marketplace/AgentTargets";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, type AdminAgent } from "@/lib/api";
import { adminAgentsQuery } from "@/lib/queries";
import { defineMessages, useT } from "@/i18n";
import { common } from "@agora/core/i18n";
import { ErrorText, LoadError, Loading, useRestartNeeded } from "./ui";

/** `mine`: the viewer's own; otherwise a colleague's shared secret (`owner`), its value never sent. */
type Secret = { key: string; preview: string | null; description: string; instance: boolean; agents: string[]; mine: boolean; shared: boolean; owner?: { id: string; name: string } };

const vaultQuery = { queryKey: ["hermes", "vault"], queryFn: () => api<Secret[]>("/admin/hermes/vault") };

/** Same rule as the api: a shell variable name. */
const KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

const messages = defineMessages({
  en: {
    title: "Technical secrets",
    text: "The bots' secrets: API keys, tokens, passwords. The list masks values; the developer view shows them.",
    add: "Add",
    listTitle: "Secrets",
    emptyTitle: "No credentials",
    emptyText: "Add an API key or a token so agents can use it.",
    all: "All agents",
    none: "No agents",
    some: (n: number, total: number) => `${n} of ${total} agents`,
    edit: "Edit",
    more: (key: string) => `More actions for ${key}`,
    removeTitle: (key: string) => `Delete ${key}?`,
    removeText: "It's removed from the .env of the instance and of every agent. Agents that use it will stop working until it's added back.",
    newTitle: "New credential",
    editTitle: (key: string) => `Edit ${key}`,
    dialogText: "Written to the Hermes .env files. New agents also get it.",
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
    share: "Share with the organization",
    shareHint: "The other admins see it exists and give it to their bots, never seeing its value.",
    shared: "shared",
    sharedBy: (name: string) => `Shared by ${name}`,
    theirsText: (name: string) => `Only ${name} sees its value and can change or delete it. You choose which agents get it.`,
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
    text: "Les secrets des bots : clés d'API, jetons, mots de passe. La liste masque les valeurs, la vue développeur les affiche.",
    add: "Ajouter",
    listTitle: "Secrets",
    emptyTitle: "Aucun credential",
    emptyText: "Ajoute une clé d'API ou un jeton pour que les agents puissent s'en servir.",
    all: "Tous les agents",
    none: "Aucun agent",
    some: (n: number, total: number) => `${n} agent${n > 1 ? "s" : ""} sur ${total}`,
    edit: "Modifier",
    more: (key: string) => `Plus d'actions pour ${key}`,
    removeTitle: (key: string) => `Supprimer ${key} ?`,
    removeText: "Il est retiré du .env de l'instance et de tous les agents. Ceux qui s'en servent ne fonctionneront plus tant qu'il n'est pas rajouté.",
    newTitle: "Nouveau credential",
    editTitle: (key: string) => `Modifier ${key}`,
    dialogText: "Écrit dans les .env de Hermes. Les nouveaux agents le reçoivent aussi.",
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
    share: "Partager avec l'organisation",
    shareHint: "Les autres admins voient qu'il existe et le donnent à leurs bots, sans jamais voir sa valeur.",
    shared: "partagé",
    sharedBy: (name: string) => `Partagé par ${name}`,
    theirsText: (name: string) => `Seul·e ${name} voit sa valeur, la modifie ou le supprime. Tu choisis les agents qui le reçoivent.`,
    devLabel: ".env de l'instance",
    reset: "Réinitialiser",
    unchanged: "Aucun changement.",
    applied: (a: number, u: number, r: number) =>
      [a && `${a} ajouté${a > 1 ? "s" : ""}`, u && `${u} modifié${u > 1 ? "s" : ""}`, r && `${r} supprimé${r > 1 ? "s" : ""}`].filter(Boolean).join(", ") + ".",
    removeManyTitle: (n: number) => `Supprimer ${n} credential${n > 1 ? "s" : ""} ?`,
    removeManyText: (keys: string) => `${keys} ${keys.includes(",") ? "seront retirés" : "sera retiré"} du .env de l'instance et de tous les agents.`,
  },
});

const isMain = (a: AdminAgent) => a.hermesProfile === "default";

export const technicalSecrets = messages;

/** What the Coffre-fort's `?open=` holds for the technical secrets: `secret:<KEY>`, `secret:new`, `secret:env` (the developer view). */
export const SECRET_NEW = "secret:new";
export const SECRET_ENV = "secret:env";
export const secretId = (key: string) => `secret:${key}`;

/**
 * The organization's technical secrets, a group of the Coffre-fort's list (admins): one row per
 * secret, its masked value and who may read it, then the instance's .env as text.
 */
export function TechnicalSecretsGroup({ selected, onSelect }: { selected: string | undefined; onSelect: (id: string) => void }) {
  const t = useT(messages);
  const { data: secrets, isPending, error } = useQuery(vaultQuery);
  const summary = useSecretSummary();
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
            <RowText title={<span className="font-mono text-xs">{s.key}</span>} preview={[s.mine ? s.preview : s.owner?.name, s.mine && s.shared && t.shared, summary(s)].filter(Boolean).join(", ")} />
          </button>
        ))
      )}
      <button type="button" aria-current={selected === SECRET_ENV || undefined} className={paneRow(selected === SECRET_ENV)} onClick={() => onSelect(SECRET_ENV)}>
        <RowIcon>
          <TerminalIcon />
        </RowIcon>
        <RowText title={t.devLabel} preview={t.developer} />
      </button>
    </PaneGroup>
  );
}

/** A row's icon in a small muted tile. */
function RowIcon({ children }: { children: ReactNode }) {
  return <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground [&_svg]:size-3.5">{children}</span>;
}

/** Who may read a secret: all agents, none, or some of them. */
function useSecretSummary() {
  const t = useT(messages);
  const { data: agents = [] } = useQuery(adminAgentsQuery);
  return (s: Secret) => {
    const granted = new Set(s.agents);
    const n = agents.filter((a) => granted.has(a.id) || (isMain(a) && s.instance)).length;
    return n === 0 ? t.none : n === agents.length ? t.all : t.some(n, agents.length);
  };
}

/**
 * The right pane for a technical secret (`id` from the list): a new one, one to edit, or the
 * instance's .env as text. Saving flags the gateway restart.
 */
export function TechnicalSecretPane({ id, onSelect }: { id: string; onSelect: (id: string | undefined) => void }) {
  const { data: secrets, isPending } = useQuery(vaultQuery);
  const { data: agents = [], isPending: agentsPending } = useQuery(adminAgentsQuery);
  if (id === SECRET_ENV) return <DeveloperView />;
  if (isPending || agentsPending) return null;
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
  agents: AdminAgent[];
  onSaved: (key: string) => void;
  onRemoved: () => void;
  onCancel: () => void;
}) {
  const t = useT(messages);
  const c = useT(common);
  const qc = useQueryClient();
  const flagRestart = useRestartNeeded();
  const [key, setKey] = useState(secret?.key ?? "");
  const [value, setValue] = useState("");
  const [shown, setShown] = useState(false);
  const initialPicked = () => {
    const granted = secret && new Set(secret.agents);
    return agents.filter((a) => !isMain(a) && (granted ? granted.has(a.id) : true)).map((a) => a.id);
  };
  const [picked, setPicked] = useState(initialPicked);
  const theirs = secret && !secret.mine ? secret.owner : undefined;
  const [shared, setShared] = useState(secret?.shared ?? false);
  const save = useMutation({
    mutationFn: () =>
      api(`/admin/hermes/vault/${encodeURIComponent(key)}`, {
        method: "PUT",
        body: JSON.stringify({ ...(value && { value }), agentIds: picked, ...(!theirs && { shared }) }),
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
    mutationFn: () => api(`/admin/hermes/vault/${encodeURIComponent(secret!.key)}`, { method: "DELETE" }),
    onSuccess: () => {
      flagRestart();
      onRemoved();
    },
    onSettled: () => qc.invalidateQueries({ queryKey: vaultQuery.queryKey }),
  });

  const nameError = key && !KEY.test(key) ? t.nameInvalid : !secret && taken(key) ? t.nameTaken : null;
  const valid = !!key && !nameError && (secret ? true : !!value);
  const dirty = !secret || !!value || picked.join() !== initialPicked().join() || shared !== secret.shared;

  return (
    <SettingsPage>
      <IdentityHeader
        media={
          <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-6">
            <KeyIcon />
          </span>
        }
        name={secret ? <span className="font-mono">{secret.key}</span> : t.newTitle}
        line={theirs ? t.sharedBy(theirs.name) : t.dialogText}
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
              {agents.length > 0 && (
                <AgentTargets
                  legend={t.agents}
                  hint={t.agentsHelp}
                  value={picked}
                  onChange={setPicked}
                  locked={agents.filter(isMain).map((a) => a.id)}
                  lockedLabel={t.main}
                />
              )}
              {!theirs && (
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="vault-shared">{t.share}</FieldLabel>
                    <FieldDescription>{t.shareHint}</FieldDescription>
                  </FieldContent>
                  <Switch id="vault-shared" checked={shared} onCheckedChange={setShared} />
                </Field>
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
