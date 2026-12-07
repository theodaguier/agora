import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CODE_ENGINE_NAMES, SSH_NAME, type CodeMachineTools, type SshHostDto, type SshLogEntry, type SshProbe, type SshTestResult } from "@agora/core";
import { common } from "@agora/core/i18n";
import { FormLabel } from "@/components/FormLabel";
import { PlusIcon, ServerIcon } from "@/components/icons";
import { PaneBody, PaneHeader, paneRow, RowText, TwoPane } from "@/components/TwoPane";
import { IdentityHeader, SettingsCard, SettingsItem, SettingsPage, useSettingsSelection } from "@/components/settings/parts";
import { AgentTargets } from "@/components/marketplace/AgentTargets";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { defineMessages, useT } from "@/i18n";
import { api } from "@/lib/api";
import { confirmAction } from "@/lib/confirm";
import { ageLabel } from "@/lib/dates";
import { copyText } from "@/lib/feedback";
import { adminAgentsQuery } from "@/lib/queries";
import { toneDot, toneText } from "@/components/views/tone";
import { cn } from "@/lib/utils";
import { ErrorText, LoadError, Loading } from "./ui";

const hostsQuery = { queryKey: ["admin", "ssh"], queryFn: () => api<SshHostDto[]>("/admin/ssh") };
// Probed again every 30 s while the page is open: the servers' status, not Agora's access to them.
const statusQuery = { queryKey: ["admin", "ssh", "status"], queryFn: () => api<Record<string, SshProbe>>("/admin/ssh/status"), refetchInterval: 30_000 };

const messages = defineMessages({
  en: {
    title: "SSH machines",
    text: "Remote machines every bot and code session can reach over SSH. Agora makes a key for each one: run its command on the machine, then test the connection.",
    listTitle: "Machines",
    add: "Add",
    empty: "No machines yet. Add one so agents can work on it.",
    untested: "Not tested",
    usedAgo: (age: string) => `used ${age} ago`,
    someBots: (n: number) => `${n} bot${n > 1 ? "s" : ""} left out`,
    edit: "Edit",
    more: (name: string) => `More actions for ${name}`,
    test: "Test the connection",
    testing: "Testing…",
    forget: "Forget the fingerprint",
    forgetTitle: (name: string) => `Forget the fingerprint of ${name}?`,
    forgetText: "Do it only if the machine was reinstalled. Agents can't reach it again until the next successful test pins its new key.",
    forgot: "Fingerprint forgotten.",
    removeTitle: (name: string) => `Delete ${name}?`,
    removeText: "Its key is deleted with it: agents can no longer reach the machine. Remove the key from its authorized_keys too.",
    newTitle: "New machine",
    editTitle: (name: string) => `Edit ${name}`,
    dialogText: "Agents reach it by its name.",
    name: "Name",
    nameHelp: "Lowercase letters, digits and dashes, e.g. prod-web.",
    nameInvalid: "Lowercase letters, digits and dashes only, starting with a letter or digit.",
    host: "Address",
    port: "Port",
    username: "User",
    description: "Purpose",
    descriptionHelp: "Shown to the agents: what runs there, what they may do.",
    bots: "Bots",
    botsHelp: "Unchecked bots can't reach it. Code sessions follow the bot that started them.",
    created: "Machine added.",
    keyTitle: "Access key",
    keyHelp: "Run this command on the machine, logged in as its user, then test the connection.",
    copy: "Copy",
    command: "Command",
    testOk: "Connected.",
    connected: "Connection verified",
    failed: (code: number) => `failed (code ${code})`,
    online: "Online",
    offline: "Offline",
    checking: "Checking…",
    latency: (ms: number) => `${ms} ms`,
    probe: "Test the server",
    probeHelp: "Checks that the server answers on this address and port. Logging in is tested once the key is on the machine.",
    errors: {
      "Invalid address.": "Invalid address.",
      "Unknown host name.": "Unknown host name.",
      "Connection refused on this port.": "Connection refused on this port.",
      "The server didn't answer in time.": "The server didn't answer in time.",
      "The server answered but isn't an SSH server.": "The server answered but isn't an SSH server.",
      "The server closed the connection.": "The server closed the connection.",
    } as Record<string, string>,
    log: "Recent use",
    logEmpty: "Never used.",
    session: "code session",
    done: "Done",
    code: "Code sessions",
    codeHelp: "Sessions can run here, each in its own worktree.",
    codeDefault: "Default machine",
    codeDefaultHelp: "New sessions run here when no machine is picked.",
    codeAgents: (names: string) => `Agents found: ${names}.`,
    codeNoAgent: "No agent found yet.",
    codeCheck: "Check again",
    server: "Agora's server",
    serverReady: "Orca runs here: the server's sessions get their worktrees from it.",
    serverOff: "Orca doesn't run on the server: its sessions' worktrees are made by git.",
    pairTitle: "See its sessions in Orca",
    pairHelp: "In your Orca, add an environment with this link: the sessions that run on the server show there, with their terminals and files.",
    pairMissing: "Orca on the server is only reachable from the server itself. Set ORCA_BIND and ORCA_PAIRING_ADDRESS (an address only your machines reach, a Tailscale IP) in infra/.env, then restart.",
    link: "Pairing link",
    codeChecking: "Checking the machine…",
  },
  fr: {
    title: "Machines SSH",
    text: "Les machines distantes que tous les bots et toutes les sessions de code peuvent joindre en SSH. Agora crée une clé pour chacune : lance sa commande sur la machine, puis teste la connexion.",
    listTitle: "Machines",
    add: "Ajouter",
    empty: "Aucune machine pour l'instant. Ajoute-en une pour que les agents puissent y travailler.",
    untested: "Pas encore testée",
    usedAgo: (age: string) => `utilisée il y a ${age}`,
    someBots: (n: number) => `${n} bot${n > 1 ? "s" : ""} exclu${n > 1 ? "s" : ""}`,
    edit: "Modifier",
    more: (name: string) => `Plus d'actions pour ${name}`,
    test: "Tester la connexion",
    testing: "Test en cours…",
    forget: "Oublier l'empreinte",
    forgetTitle: (name: string) => `Oublier l'empreinte de ${name} ?`,
    forgetText: "Seulement si la machine a été réinstallée. Les agents ne peuvent plus la joindre jusqu'au prochain test réussi, qui épingle sa nouvelle clé.",
    forgot: "Empreinte oubliée.",
    removeTitle: (name: string) => `Supprimer ${name} ?`,
    removeText: "Sa clé est supprimée avec elle : les agents ne peuvent plus joindre la machine. Retire aussi la clé de son authorized_keys.",
    newTitle: "Nouvelle machine",
    editTitle: (name: string) => `Modifier ${name}`,
    dialogText: "Les agents la joignent par son nom.",
    name: "Nom",
    nameHelp: "Minuscules, chiffres et tirets, par exemple prod-web.",
    nameInvalid: "Minuscules, chiffres et tirets uniquement, en commençant par une lettre ou un chiffre.",
    host: "Adresse",
    port: "Port",
    username: "Utilisateur",
    description: "Usage",
    descriptionHelp: "Montré aux agents : ce qui y tourne, ce qu'ils peuvent y faire.",
    bots: "Bots",
    botsHelp: "Les bots décochés ne peuvent pas la joindre. Une session de code suit le bot qui l'a lancée.",
    created: "Machine ajoutée.",
    keyTitle: "Clé d'accès",
    keyHelp: "Lance cette commande sur la machine, connecté en tant que son utilisateur, puis teste la connexion.",
    copy: "Copier",
    command: "Commande",
    testOk: "Connexion réussie.",
    connected: "Connexion vérifiée",
    failed: (code: number) => `échec (code ${code})`,
    online: "En ligne",
    offline: "Hors ligne",
    checking: "Vérification…",
    latency: (ms: number) => `${ms} ms`,
    probe: "Tester le serveur",
    probeHelp: "Vérifie que le serveur répond à cette adresse et sur ce port. La connexion se teste une fois la clé posée sur la machine.",
    errors: {
      "Invalid address.": "Adresse invalide.",
      "Unknown host name.": "Nom d'hôte inconnu.",
      "Connection refused on this port.": "Connexion refusée sur ce port.",
      "The server didn't answer in time.": "Le serveur n'a pas répondu à temps.",
      "The server answered but isn't an SSH server.": "Le serveur répond, mais ce n'est pas un serveur SSH.",
      "The server closed the connection.": "Le serveur a fermé la connexion.",
    },
    log: "Utilisations récentes",
    logEmpty: "Jamais utilisée.",
    session: "session de code",
    done: "Terminé",
    code: "Sessions de code",
    codeHelp: "Les sessions peuvent y tourner, chacune dans son propre worktree.",
    codeDefault: "Machine par défaut",
    codeDefaultHelp: "Les nouvelles sessions y tournent quand aucune machine n'est choisie.",
    codeAgents: (names: string) => `Agents trouvés : ${names}.`,
    codeNoAgent: "Aucun agent trouvé pour l'instant.",
    codeCheck: "Vérifier à nouveau",
    server: "Serveur d'Agora",
    serverReady: "Orca tourne ici : les sessions du serveur ont leur worktree par lui.",
    serverOff: "Orca ne tourne pas sur le serveur : les worktrees de ses sessions sont faits par git.",
    pairTitle: "Voir ses sessions dans Orca",
    pairHelp: "Dans ton Orca, ajoute un environnement avec ce lien : les sessions qui tournent sur le serveur y apparaissent, avec leurs terminaux et leurs fichiers.",
    pairMissing: "L'Orca du serveur n'est joignable que depuis le serveur. Renseigne ORCA_BIND et ORCA_PAIRING_ADDRESS (une adresse que seules tes machines joignent, une IP Tailscale) dans infra/.env, puis redémarre.",
    link: "Lien d'appairage",
    codeChecking: "Vérification de la machine…",
  },
});

const address = (h: Pick<SshHostDto, "username" | "host" | "port">) => `${h.username}@${h.host}${h.port !== 22 ? `:${h.port}` : ""}`;

/**
 * Settings › Machines SSH (apps/api ssh.ts), Figma « Agora v3 · réglages » list pages: the machines on
 * the left (« + » to add one), the selected machine on the right, its settings, key and use in cards.
 */
export function Machines() {
  const t = useT(messages);
  const { data: hosts, isPending, error } = useQuery(hostsQuery);
  // `?open=`: a machine's id, or `new` to add one; the first machine until another is picked.
  const { open, selected, select } = useSettingsSelection(hosts?.[0]?.id);
  const { data: status } = useQuery({ ...statusQuery, enabled: !!hosts?.length });
  const host = hosts?.find((h) => h.id === selected);

  const list = (
    <>
      <PaneHeader
        title={t.title}
        count={hosts?.length}
        action={
          <Button variant="secondary" size="icon-sm" aria-label={t.newTitle} title={t.newTitle} aria-pressed={selected === NEW} onClick={() => select(NEW)}>
            <PlusIcon />
          </Button>
        }
      />
      <PaneBody>
        {isPending ? (
          <Loading />
        ) : error ? (
          <LoadError error={error} />
        ) : (
          <div role="list" className="flex flex-col gap-px">
            <button type="button" role="listitem" aria-current={selected === SERVER || undefined} className={paneRow(selected === SERVER)} onClick={() => select(SERVER)}>
              <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground [&_svg]:size-3.5">
                <ServerIcon />
              </span>
              <RowText title={t.server} preview={window.location.host} />
            </button>
            {!hosts?.length && <p className="px-2 pt-2 text-ui text-muted-foreground">{t.empty}</p>}
            {hosts.map((h) => (
              <button key={h.id} type="button" role="listitem" aria-current={selected === h.id || undefined} className={paneRow(selected === h.id)} onClick={() => select(h.id)}>
                <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground [&_svg]:size-3.5">
                  <ServerIcon />
                </span>
                <RowText
                  title={h.name}
                  preview={address(h)}
                  time={h.hostKeyFingerprint ? <ServerStatus probe={status?.[h.id]} /> : <span className={toneText.warning}>{t.untested}</span>}
                />
              </button>
            ))}
          </div>
        )}
      </PaneBody>
    </>
  );

  const detail =
    selected === SERVER ? (
      <ServerPane />
    ) : selected === NEW ? (
      <MachinePane key={NEW} onSaved={(h) => select(h.id)} onRemoved={() => select(undefined)} />
    ) : host ? (
      <MachinePane key={host.id} host={host} onSaved={() => {}} onRemoved={() => select(undefined)} />
    ) : null;

  return (
    <TwoPane list={list} detailOpen={!!open} onBack={() => select(undefined)}>
      {detail}
    </TwoPane>
  );
}

const NEW = "new";
/** Agora's own server, pinned first in the list. */
const SERVER = "server";

/** Tests a machine; the toast says how it went (the first success pins its host key). */
function useTest() {
  const t = useT(messages);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const r = await api<SshTestResult>(`/admin/ssh/${id}/test`, { method: "POST" });
      if (!r.ok) throw new Error(r.error);
      return r;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: hostsQuery.queryKey }),
    meta: { loading: t.testing, success: (r: SshTestResult) => (r.ok ? t.testOk : undefined) },
  });
}

/** A machine in the right pane: who it is, its key until it's reached, its settings, its actions, its recent use. */
function MachinePane({ host, onSaved, onRemoved }: { host?: SshHostDto; onSaved: (h: SshHostDto) => void; onRemoved: () => void }) {
  const t = useT(messages);
  const c = useT(common);
  const qc = useQueryClient();
  const { data: agents = [] } = useQuery(adminAgentsQuery);
  const initial = {
    name: host?.name ?? "",
    host: host?.host ?? "",
    port: String(host?.port ?? 22),
    username: host?.username ?? "",
    description: host?.description ?? "",
    excluded: host?.excludedAgentIds ?? [],
  };
  const [name, setName] = useState(initial.name);
  const [hostname, setHostname] = useState(initial.host);
  const [port, setPort] = useState(initial.port);
  const [username, setUsername] = useState(initial.username);
  const [description, setDescription] = useState(initial.description);
  // Kept as the bots left out: every other bot, including one made later, reaches it.
  const [excluded, setExcluded] = useState<string[]>(initial.excluded);
  const invalidate = () => qc.invalidateQueries({ queryKey: hostsQuery.queryKey });
  // The test mode: probes the address as typed, saved or not.
  const probe = useMutation({
    mutationFn: () => api<SshProbe>("/admin/ssh/probe", { method: "POST", body: JSON.stringify({ host: hostname.trim(), port: Number(port) }) }),
    meta: { error: false },
  });
  const test = useTest();
  const remove = useMutation({
    mutationFn: () => api(`/admin/ssh/${host!.id}`, { method: "DELETE" }),
    onSuccess: onRemoved,
    onSettled: invalidate,
  });
  const forget = useMutation({
    mutationFn: () => api(`/admin/ssh/${host!.id}/forget-host-key`, { method: "POST" }),
    onSettled: invalidate,
  });
  const { data: status } = useQuery({ ...statusQuery, enabled: !!host });
  const shown = probe.isPending ? undefined : (probe.data ?? (host && hostname === host.host && Number(port) === host.port ? status?.[host.id] : undefined));
  const probed = probe.isPending || !!shown;
  const allowed = agents.filter((a) => !excluded.includes(a.id)).map((a) => a.id);
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name,
        host: hostname.trim(),
        port: Number(port),
        username: username.trim(),
        description,
        excludedAgentIds: excluded,
      };
      return host
        ? api<SshHostDto>(`/admin/ssh/${host.id}`, { method: "PATCH", body: JSON.stringify(body) })
        : api<SshHostDto>("/admin/ssh", { method: "POST", body: JSON.stringify(body) });
    },
    onSuccess: async (saved) => {
      await invalidate();
      onSaved(saved);
    },
    // The pane stays open on the machine: the toast says it's saved; a new one opens on its key.
    meta: { error: false, success: host ? c.saved : undefined },
  });

  const nameError = name && !SSH_NAME.test(name) ? t.nameInvalid : null;
  const portNumber = Number(port);
  const portValid = Number.isInteger(portNumber) && portNumber > 0 && portNumber < 65536;
  const valid = !!name && !nameError && !!hostname.trim() && !!username.trim() && portValid;
  const dirty =
    name !== initial.name ||
    hostname !== initial.host ||
    port !== initial.port ||
    username !== initial.username ||
    description !== initial.description ||
    excluded.join() !== initial.excluded.join();

  return (
    <SettingsPage>
      <IdentityHeader
        media={
          <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-6">
            <ServerIcon />
          </span>
        }
        name={host?.name ?? t.newTitle}
        line={host ? address(host) : t.dialogText}
      />
      {/* Not yet reached: putting its key on the machine is the next step, first. */}
      {host && !host.hostKeyFingerprint && (
        <Card>
          <CardContent>
            <PublicKey host={host} />
          </CardContent>
        </Card>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) save.mutate();
        }}
      >
        <Card>
          <CardContent>
            <FieldGroup>
              <Field data-invalid={!!nameError}>
                <FormLabel htmlFor="ssh-name" required>
                  {t.name}
                </FormLabel>
                <Input
                  id="ssh-name"
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus={!host}
                  aria-invalid={!!nameError}
                  value={name}
                  onChange={(e) => setName(e.target.value.toLowerCase())}
                />
                <FieldDescription>{nameError ?? t.nameHelp}</FieldDescription>
              </Field>
              <div className="grid grid-cols-[1fr_6rem] gap-3">
                <Field>
                  <FormLabel htmlFor="ssh-host" required>
                    {t.host}
                  </FormLabel>
                  <Input
                    id="ssh-host"
                    autoComplete="off"
                    spellCheck={false}
                    value={hostname}
                    onChange={(e) => {
                      setHostname(e.target.value);
                      probe.reset();
                    }}
                  />
                  {probed && (
                    <FieldDescription>
                      <ServerStatus probe={shown} detailed />
                    </FieldDescription>
                  )}
                </Field>
                <Field>
                  <FormLabel htmlFor="ssh-port" required>
                    {t.port}
                  </FormLabel>
                  <Input
                    id="ssh-port"
                    inputMode="numeric"
                    value={port}
                    onChange={(e) => {
                      setPort(e.target.value.replace(/\D/g, ""));
                      probe.reset();
                    }}
                  />
                </Field>
              </div>
              <Field>
                <FormLabel htmlFor="ssh-user" required>
                  {t.username}
                </FormLabel>
                <Input id="ssh-user" autoComplete="off" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} />
              </Field>
              <Field>
                <FormLabel htmlFor="ssh-description">{t.description}</FormLabel>
                <Textarea id="ssh-description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
                <FieldDescription>{t.descriptionHelp}</FieldDescription>
              </Field>
              {agents.length > 0 && <AgentTargets legend={t.bots} hint={t.botsHelp} value={allowed} onChange={(ids) => setExcluded(agents.filter((a) => !ids.includes(a.id)).map((a) => a.id))} />}
              <ErrorText error={probe.error} />
              <ErrorText error={save.error} />
            </FieldGroup>
          </CardContent>
          {(!host || dirty) && (
            <CardFooter className="justify-end gap-2">
              {/* Before it exists, check the address answers; once saved, its own test (with its key) does it. */}
              {!host && (
                <Button
                  type="button"
                  variant="outline"
                  className="mr-auto"
                  title={t.probeHelp}
                  disabled={!hostname.trim() || !portValid || probe.isPending}
                  onClick={() => probe.mutate()}
                >
                  {probe.isPending ? t.testing : t.probe}
                </Button>
              )}
              <Button type="submit" disabled={!valid || !dirty || save.isPending}>
                {save.isPending ? c.saving : host ? c.save : c.create}
              </Button>
            </CardFooter>
          )}
        </Card>
      </form>
      {host?.hostKeyFingerprint && <CodeSessions host={host} />}
      {host?.hostKeyFingerprint && (
        <Card>
          <CardContent>
            <PublicKey host={host} />
          </CardContent>
        </Card>
      )}
      {host && (
        <SettingsCard>
          {host.hostKeyFingerprint && (
            <SettingsItem
              label={t.forget}
              chevron={false}
              disabled={forget.isPending}
              onClick={async () => (await confirmAction({ title: t.forgetTitle(host.name), description: t.forgetText, action: t.forget })) && forget.mutate()}
            />
          )}
          <SettingsItem
            label={c.delete}
            tone="destructive"
            disabled={remove.isPending}
            onClick={async () => (await confirmAction({ title: t.removeTitle(host.name), description: t.removeText, action: c.delete })) && remove.mutate()}
          />
        </SettingsCard>
      )}
      {host && (
        <Card>
          <CardContent>
            <UsageLog host={host} />
          </CardContent>
        </Card>
      )}
    </SettingsPage>
  );
}

/** Agora's own server: its Orca, and the link that pairs one's own Orca with it (apps/api server-orca.ts). */
function ServerPane() {
  const t = useT(messages);
  const { data } = useQuery({ queryKey: ["admin", "ssh", "server-orca"], queryFn: () => api<{ installed: boolean; ready: boolean; endpoint: string | null; pairingUrl: string | null }>("/admin/ssh/server-orca") });
  const local = !data?.endpoint || /\/\/(127\.0\.0\.1|localhost|0\.0\.0\.0)[:/]/.test(data.endpoint);
  return (
    <SettingsPage>
      <IdentityHeader
        media={
          <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-6">
            <ServerIcon />
          </span>
        }
        name={t.server}
        line={data ? (data.ready ? t.serverReady : t.serverOff) : t.checking}
      />
      {data?.ready && (
        <Card>
          <CardContent>
            <FieldSet className="min-w-0">
              <FieldLegend variant="label">{t.pairTitle}</FieldLegend>
              <FieldDescription>{data.pairingUrl && !local ? t.pairHelp : t.pairMissing}</FieldDescription>
              {data.pairingUrl && !local && (
                <InputGroup>
                  <InputGroupInput readOnly aria-label={t.link} value={data.pairingUrl} onFocus={(e) => e.currentTarget.setSelectionRange(0, 0)} className="font-mono text-xs" />
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton size="sm" onClick={() => copyText(data.pairingUrl!)}>
                      {t.copy}
                    </InputGroupButton>
                  </InputGroupAddon>
                </InputGroup>
              )}
            </FieldSet>
          </CardContent>
        </Card>
      )}
    </SettingsPage>
  );
}

const codeSettingsQuery = { queryKey: ["admin", "ssh", "code-settings"], queryFn: () => api<{ defaultHostId: string | null }>("/admin/ssh/code-settings") };

/**
 * Code sessions on this machine (apps/api code-machine.ts): switched on once the server checked it has
 * what they need (refused otherwise, with why), and the machine new sessions go to by default.
 */
function CodeSessions({ host }: { host: SshHostDto }) {
  const t = useT(messages);
  const qc = useQueryClient();
  const { data: settings } = useQuery(codeSettingsQuery);
  const isDefault = settings?.defaultHostId === host.id;
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: hostsQuery.queryKey }), qc.invalidateQueries({ queryKey: codeSettingsQuery.queryKey })]);
  const setDefault = useMutation({
    mutationFn: (on: boolean) => api("/admin/ssh/code-settings", { method: "PUT", body: JSON.stringify({ defaultHostId: on ? host.id : null }) }),
    onSettled: refresh,
  });
  const toggle = useMutation({
    mutationFn: (on: boolean) => api<SshHostDto>(`/admin/ssh/${host.id}`, { method: "PATCH", body: JSON.stringify({ codeSessions: on }) }),
    onSuccess: (saved) => {
      // Off: it is no longer where new sessions go.
      if (!saved.codeSessions && isDefault) setDefault.mutate(false);
    },
    onSettled: refresh,
    meta: { error: false, loading: t.codeChecking },
  });
  const check = useMutation({
    mutationFn: () => api<CodeMachineTools>(`/admin/ssh/${host.id}/code-check`, { method: "POST" }),
    onSettled: refresh,
    meta: { error: false, loading: t.codeChecking },
  });
  const tools = host.codeTools;
  const agents = (["claude", "codex", "cursor"] as const).filter((e) => tools?.[e]).map((e) => CODE_ENGINE_NAMES[e]);
  const checked = tools ? `${agents.length ? t.codeAgents(agents.join(", ")) : t.codeNoAgent}` : undefined;
  return (
    <SettingsCard>
      <Item size="xs" role="listitem" className="flex-nowrap">
        <ItemContent className="min-w-0">
          <ItemTitle>{t.code}</ItemTitle>
          <ItemDescription>{[t.codeHelp, host.codeSessions && checked].filter(Boolean).join(" ")}</ItemDescription>
          <ErrorText error={toggle.error ?? check.error} />
        </ItemContent>
        <ItemActions>
          {host.codeSessions && (
            <Button variant="ghost" size="sm" disabled={check.isPending} onClick={() => check.mutate()}>
              {t.codeCheck}
            </Button>
          )}
          <Switch aria-label={t.code} checked={host.codeSessions} disabled={toggle.isPending} onCheckedChange={(on) => toggle.mutate(on)} />
        </ItemActions>
      </Item>
      {host.codeSessions && (
        <Item size="xs" role="listitem" className="flex-nowrap">
          <ItemContent className="min-w-0">
            <ItemTitle>{t.codeDefault}</ItemTitle>
            <ItemDescription>{t.codeDefaultHelp}</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Switch aria-label={t.codeDefault} checked={isDefault} disabled={setDefault.isPending} onCheckedChange={(on) => setDefault.mutate(on)} />
          </ItemActions>
        </Item>
      )}
    </SettingsCard>
  );
}

/** The command that puts its key on the machine, and the test that pins the machine's identity. */
function PublicKey({ host }: { host: SshHostDto }) {
  const t = useT(messages);
  const test = useTest();
  const command = `mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo '${host.publicKey}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys`;
  return (
    // min-w-0: a fieldset is as wide as its content by default, and the command would push the dialog open.
    <FieldSet className="min-w-0">
      <FieldLegend variant="label">{t.keyTitle}</FieldLegend>
      <FieldDescription>{t.keyHelp}</FieldDescription>
      <InputGroup>
        <InputGroupInput
          readOnly
          aria-label={t.command}
          value={command}
          // Focused when the dialog opens: show its start, not its end.
          onFocus={(e) => e.currentTarget.setSelectionRange(0, 0)}
          className="font-mono text-xs"
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton size="sm" onClick={() => copyText(command)}>
            {t.copy}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <div className="flex items-center gap-3">
        <Button type="button" variant="outline" size="sm" disabled={test.isPending} onClick={() => test.mutate(host.id)}>
          {test.isPending ? t.testing : t.test}
        </Button>
        {host.hostKeyFingerprint && <span className={cn("text-sm", toneText.success)}>{t.connected}</span>}
      </div>
    </FieldSet>
  );
}

/** A server's status: a coloured dot and its word; `detailed` adds why it is offline, or what answered. */
function ServerStatus({ probe, detailed }: { probe?: SshProbe; detailed?: boolean }) {
  const t = useT(messages);
  const tone = !probe ? "neutral" : probe.online ? "success" : "danger";
  const label = !probe ? t.checking : probe.online ? t.online : t.offline;
  const detail = detailed && probe && !probe.online && (t.errors[probe.error] ?? probe.error);
  return (
    <span className="inline-flex min-w-0 shrink-0 items-center gap-1.5" title={probe && !probe.online ? (t.errors[probe.error] ?? probe.error) : undefined}>
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", toneDot[tone])} />
      <span className={toneText[tone]}>{label}</span>
      {probe?.online && <span className="text-subtle-foreground">{t.latency(probe.latencyMs)}</span>}
      {detail && <span className="ml-1.5 truncate">{detail}</span>}
    </span>
  );
}

function UsageLog({ host }: { host: SshHostDto }) {
  const t = useT(messages);
  const { data: entries, isPending } = useQuery({ queryKey: ["admin", "ssh", host.id, "log"], queryFn: () => api<SshLogEntry[]>(`/admin/ssh/${host.id}/log`) });
  return (
    <FieldSet>
      <FieldLegend variant="label">{t.log}</FieldLegend>
      {isPending ? (
        <Loading />
      ) : !entries?.length ? (
        <FieldDescription>{t.logEmpty}</FieldDescription>
      ) : (
        <ItemGroup>
          {entries.map((e) => (
            <Item size="xs" key={e.id} className="px-0">
              <ItemContent className="min-w-0">
                <ItemTitle className="w-full truncate font-mono text-xs">{e.command ?? t.session}</ItemTitle>
                <ItemDescription className="flex min-w-0 items-center gap-3">
                  {[e.agentName, e.userName, ageLabel(new Date(e.at))].filter(Boolean).map((f, i) => (
                    <span key={i} className="truncate">
                      {f}
                    </span>
                  ))}
                  {e.exitCode !== null && e.exitCode !== 0 && <span className={toneText.danger}>{t.failed(e.exitCode)}</span>}
                </ItemDescription>
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
      )}
    </FieldSet>
  );
}
