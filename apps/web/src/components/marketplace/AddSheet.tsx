import { RequiredMark } from "@/components/FormLabel";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpenIcon, PuzzleIcon } from "@/components/icons";
import { useState } from "react";
import { ErrorText, useRestartNeeded } from "@/components/admin/ui";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Item as ItemRow, ItemContent, ItemDescription } from "@/components/ui/item";
import { api, ApiError, type McpRequest } from "@/lib/api";
import { confirmAction } from "@/lib/confirm";
import { needsOwnClient, oauthClientOf } from "@/lib/oauth-client";
import { adminAgentsQuery } from "@/lib/queries";
import { useSkillOwners, type Item } from "./data";
import { defineMessages, tr, useT } from "@/i18n";
import { common, integrations } from "@agora/core/i18n";
import { envValue, envValues, guessIntegrationType, isUrlEnvName, type IntegrationType } from "@agora/core";
import { AgentTargets } from "./AgentTargets";
import { InitialTile, IntegrationTile, IntegrationTypeSelect } from "./IntegrationType";
import { SheetHeader } from "./layout";
import { OAuthClientFields } from "./OAuthClientFields";
import { useMcpOAuth } from "./use-mcp-oauth";

const messages = defineMessages({
  en: {
    hermesError: (error: string) => `Hermes: ${error}`,
    notConfirmed: "Hermes didn't confirm the installation.",
    tooLong: "The installation is taking too long.",
    disablingFor: (name?: string) => `Removing from ${name}…`,
    installingConnector: "Installing the connector…",
    installingServer: "Installing the server…",
    installingFor: (name?: string) => `Installing for ${name}…`,
    enablingPlugin: "Enabling the plugin…",
    installingPlugin: "Installing the plugin…",
    mcpSubtitle: "MCP connector, installed for the whole instance",
    registrySubtitle: (remote: boolean) => `MCP registry, ${remote ? "remote server" : "runs on the Hermes machine"}`,
    skillSubtitle: (source: string) => `Skill from ${source}`,
    pluginSubtitle: "Hermes plugin, loaded by the whole instance",
    skillInstalled: "Skill installed.",
    added: "Added. Restart Hermes (banner above) so agents load it.",
    verdict: (verdict: string) =>
      `Hermes's security check rated this skill “${verdict}” (external install commands, for example). It was allowed under Hermes's policy for this source. Review it before leaving it active.`,
    forceTitle: "Install anyway?",
    forceAction: "Install anyway",
    forcedVerdict: (verdict: string) =>
      `Installed despite Hermes's security check (“${verdict}”). Review it before leaving it active.`,
    done: "Done",
    configuration: "Configuration",
    stdioBefore: "This server runs third-party code on the Hermes machine:",
    stdioAfter: ". Check its repository before adding it.",
    token: "Access token",
    tokenHelp: "Sent as an Authorization: Bearer header, stored in Hermes's .env.",
    oauth: "This server requires an OAuth sign-in",
    oauthDetected: "Detected: the server asks for a sign-in.",
    signInNext: "Adding it opens a tab to sign in to the service and allow access.",
    authorizing: "Waiting for your sign-in…",
    authorizeAgain: "Sign in",
    signedIn: "Connected. Restart Hermes (banner above) so agents load it.",
    authorizeLater: "This server asks for a sign-in: authorize it from Installed › Reconfigure.",
    enableForAgents: "Enable for agents",
    installForAgents: "Install for agents",
    defaultProfile: "The default profile (Server admin) has access automatically.",
  },
  fr: {
    hermesError: (error: string) => `Hermes : ${error}`,
    notConfirmed: "Hermes n'a pas confirmé l'installation.",
    tooLong: "L'installation prend trop de temps.",
    disablingFor: (name?: string) => `Retrait pour ${name}…`,
    installingConnector: "Installation du connecteur…",
    installingServer: "Installation du serveur…",
    installingFor: (name?: string) => `Installation pour ${name}…`,
    enablingPlugin: "Activation du plugin…",
    installingPlugin: "Installation du plugin…",
    mcpSubtitle: "Connecteur MCP, installé pour toute l'instance",
    registrySubtitle: (remote: boolean) => `Registre MCP, ${remote ? "serveur distant" : "exécuté sur la machine Hermes"}`,
    skillSubtitle: (source: string) => `Skill de ${source}`,
    pluginSubtitle: "Plugin Hermes, chargé par toute l'instance",
    skillInstalled: "Skill installé.",
    added: "Ajouté. Redémarre Hermes (bandeau ci-dessus) pour que les agents le chargent.",
    verdict: (verdict: string) =>
      `Le contrôle de sécurité de Hermes a classé ce skill « ${verdict} » (commandes d'installation externes, par exemple). Il a été autorisé selon la politique de Hermes pour cette source. Vérifie-le avant de le laisser actif.`,
    forceTitle: "Installer quand même ?",
    forceAction: "Installer quand même",
    forcedVerdict: (verdict: string) =>
      `Installé malgré le contrôle de sécurité de Hermes (« ${verdict} »). Vérifie-le avant de le laisser actif.`,
    done: "Terminé",
    configuration: "Configuration",
    stdioBefore: "Ce serveur exécute du code tiers sur la machine Hermes :",
    stdioAfter: ". Vérifie son dépôt avant de l'ajouter.",
    token: "Jeton d'accès",
    tokenHelp: "Envoyé en en-tête Authorization: Bearer, stocké dans le .env de Hermes.",
    oauth: "Ce serveur demande une connexion OAuth",
    oauthDetected: "Détecté : le serveur demande une connexion.",
    signInNext: "L'ajout ouvre un onglet pour te connecter au service et autoriser l'accès.",
    authorizing: "En attente de ta connexion…",
    authorizeAgain: "Se connecter",
    signedIn: "Connecté. Redémarre Hermes (bandeau ci-dessus) pour que les agents le chargent.",
    authorizeLater: "Ce serveur demande une connexion : autorise-le depuis Installés › Reconfigurer.",
    enableForAgents: "Activer pour les agents",
    installForAgents: "Installer pour les agents",
    defaultProfile: "Le profil par défaut (Admin Serveur) y a accès automatiquement.",
  },
});

const envName = (e: string | { name: string }) => (typeof e === "string" ? e : e.name);

/**
 * Waits for a Hermes dashboard background task to finish (skill install).
 * The exit code is 0 even on failure, so we read the log of the
 * last run to know whether the skill was actually installed.
 */
async function waitAction(name: string) {
  for (let i = 0; i < 120; i++) {
    const s = await api<{ running: boolean; exit_code: number | null; lines?: string[] }>(
      `/admin/hermes/actions/${encodeURIComponent(name)}`,
    );
    if (!s.running) {
      const lines = s.lines ?? [];
      const start = lines.map((l) => l.startsWith("===") && l.includes(" started ")).lastIndexOf(true);
      const run = lines.slice(start + 1).join("\n");
      const error = run.match(/Error:\s*([\s\S]*?)(?:\n\n|$)/);
      if (error) throw new Error(tr(messages).hermesError(error[1]!.replace(/\s+/g, " ").trim()));
      if (s.exit_code !== 0 || !/^Installed:/m.test(run)) throw new Error(tr(messages).notConfirmed);
      return run.match(/Verdict:\s*(\w+)/)?.[1] ?? null;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(tr(messages).tooLong);
}

export function AddSheet({ item, onDone }: { item: Item; onDone: () => void }) {
  const t = useT(messages);
  const c = useT(common);
  const qc = useQueryClient();
  const flagRestart = useRestartNeeded();
  const i = useT(integrations);
  const { data: agents = [] } = useQuery(adminAgentsQuery);
  const agentNames = new Map(agents.map((a) => [a.id, a.name]));
  // Every bot gets it unless unticked (connectors: the server gives it to all, see enableMcpForAllAgents).
  const [excluded, setExcluded] = useState<string[]>([]);
  const { owners } = useSkillOwners();
  const [progress, setProgress] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<string | null>(null);
  const [forced, setForced] = useState(false);
  const env = item.kind === "mcp" ? item.entry.required_env.map(envName) : [];
  const reg = item.kind === "registry" ? item.server : null;
  const isMcp = item.kind === "mcp" || item.kind === "registry";
  const serverName = reg ? reg.hermesName : item.name;
  // A remote server from the registry doesn't say it signs in through OAuth: asked to the server itself.
  const probe = reg?.transport === "remote" && !reg.bearer;
  const detected = useQuery({
    queryKey: ["mcp-registry", "oauth", reg?.id],
    queryFn: () => api<{ oauth: boolean }>(`/admin/hermes/mcp/registry/oauth?id=${encodeURIComponent(reg!.id)}`),
    enabled: probe,
    staleTime: 10 * 60_000,
  });
  const [oauthChoice, setOauth] = useState<boolean | null>(null);
  const oauth = probe && (oauthChoice ?? detected.data?.oauth ?? false);
  const signIn = oauth || (item.kind === "mcp" && item.entry.auth_type === "oauth");
  const authorize = useMcpOAuth();
  const [client, setClient] = useState({ client_id: "", client_secret: "", scope: "" });
  // Installed in Hermes, sign-in still to do: a new attempt (own OAuth client) only authorizes.
  const [declared, setDeclared] = useState<McpRequest | null>(null);
  const [authorizeLater, setAuthorizeLater] = useState(false);
  const perAgent = item.kind !== "plugin";
  const installedOn = item.kind === "skill" ? (owners.get(item.name) ?? []) : [];
  const choosable = agents.filter((a) => !(isMcp && a.hermesProfile === "default") && !installedOn.includes(a.id));
  const targets = choosable.filter((a) => !excluded.includes(a.id)).map((a) => a.id);
  const setTargets = (ids: string[]) => setExcluded(choosable.filter((a) => !ids.includes(a.id)).map((a) => a.id));
  const [type, setType] = useState<IntegrationType>(("type" in item && item.type) || guessIntegrationType(item.name, item.description));

  /** Installed, the connector went to every bot: off again for those unticked. */
  const enableFor = async (server: string) => {
    for (const id of excluded) {
      setProgress(t.disablingFor(agentNames.get(id)));
      await api(`/admin/hermes/agents/${id}/mcp/${server}`, { method: "PUT", body: JSON.stringify({ enabled: false }) });
    }
    flagRestart();
  };

  /**
   * OAuth sign-in in the app, as for a connector a bot asks for: the server installed by
   * Hermes is reopened as a request, declared again with our callback, then authorized.
   */
  const installAndSignIn = (installInHermes: () => Promise<unknown>) => {
    const oauth_client = oauthClientOf(client);
    return authorize.authorize(async () => {
      let req = declared;
      if (!req) {
        await installInHermes();
        req = await api<McpRequest>(`/mcp-requests/reconfigure/${encodeURIComponent(serverName)}`, { method: "POST" });
        setDeclared(req);
      }
      setProgress(t.authorizing);
      await api(`/mcp-requests/${req.id}/install`, { method: "POST", body: JSON.stringify({ auth: "oauth", ...(oauth_client && { oauth_client }) }) });
      return req.id;
    });
  };

  const add = useMutation({
    mutationFn: async (values: Record<string, string>) => {
      if (isMcp && signIn) {
        await installAndSignIn(async () => {
          if (item.kind === "mcp") {
            setProgress(t.installingConnector);
            await api("/admin/hermes/mcp/catalog/install", { method: "POST", body: JSON.stringify({ name: item.name, env: values, type }) });
          } else {
            setProgress(t.installingServer);
            const env = Object.fromEntries(Object.entries(values).filter(([, v]) => v));
            await api("/admin/hermes/mcp/registry/install", { method: "POST", body: JSON.stringify({ id: reg!.id, env, oauth: true, type }) });
          }
          await enableFor(serverName);
        });
      } else if (item.kind === "mcp") {
        setProgress(t.installingConnector);
        await api("/admin/hermes/mcp/catalog/install", { method: "POST", body: JSON.stringify({ name: item.name, env: values, type }) });
        await enableFor(item.name);
      } else if (item.kind === "registry") {
        setProgress(t.installingServer);
        const { bearer_token, ...rest } = values;
        const env = Object.fromEntries(Object.entries(rest).filter(([, v]) => v));
        const res = await api<{ oauth?: boolean }>("/admin/hermes/mcp/registry/install", {
          method: "POST",
          body: JSON.stringify({ id: item.server.id, env, type, ...(bearer_token ? { bearer_token } : {}) }),
        });
        await enableFor(item.server.hermesName);
        // The server asked for a sign-in after all (unseen when the sheet opened): too late to open a tab here.
        if (res.oauth) setAuthorizeLater(true);
      } else if (item.kind === "skill") {
        let force = false;
        for (const id of targets) {
          setProgress(t.installingFor(agentNames.get(id)));
          // skills.sh: installed by the app, the verdict comes back at once; otherwise a Hermes task to wait for.
          const install = () =>
            api<{ name?: string; verdict?: string | null }>(`/admin/hermes/agents/${id}/skills-hub/install`, {
              method: "POST",
              body: JSON.stringify({ identifier: item.identifier, ...(force && { force }) }),
            });
          const r = await install().catch(async (err) => {
            // skills.sh: blocked by Hermes's scan, which the admin may override, once for every ticked bot.
            if (force || !(err instanceof ApiError && err.status === 409)) throw err;
            if (!(await confirmAction({ title: t.forceTitle, description: err.message, action: t.forceAction }))) throw err;
            force = true;
            setForced(true);
            return install();
          });
          const v = r?.name ? await waitAction(r.name) : (r?.verdict ?? null);
          if (v && v !== "SAFE") setVerdict(v);
        }
      } else if (item.plugin) {
        setProgress(t.enablingPlugin);
        await api(`/admin/hermes/plugins/${encodeURIComponent(item.plugin.name)}/enable`, { method: "POST" });
        flagRestart();
      } else {
        setProgress(t.installingPlugin);
        await api("/admin/hermes/plugins/install", { method: "POST", body: JSON.stringify({ identifier: item.identifier }) });
        flagRestart();
      }
    },
    onSettled: () => {
      setProgress(null);
      qc.invalidateQueries({ queryKey: ["hermes"] });
      // The "/" menu lists the bots' skills and connectors.
      qc.invalidateQueries({ queryKey: ["commands"] });
    },
    // The sheet tells what's next once added, and what failed next to its button.
    meta: { success: item.kind === "skill" ? t.skillInstalled : c.added, error: false },
  });

  const Icon = item.kind === "skill" ? BookOpenIcon : PuzzleIcon;
  const done = add.isSuccess;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <SheetHeader
        media={isMcp ? <IntegrationTile type={type} server={item.name} /> : <InitialTile icon={<Icon />} />}
        title={item.name}
        description={
          <>
            {item.kind === "mcp" && t.mcpSubtitle}
            {reg && t.registrySubtitle(reg.transport === "remote")}
            {item.kind === "skill" && t.skillSubtitle(item.source)}
            {item.kind === "plugin" && t.pluginSubtitle}
          </>
        }
      />
      <p className="text-sm text-muted-foreground">{item.description}</p>

      {done ? (
        <Card>
          <CardContent className="flex flex-col gap-2">
            <p>{item.kind === "skill" ? t.skillInstalled : signIn ? t.signedIn : t.added}</p>
            {authorizeLater && <p className="text-sm text-muted-foreground">{t.authorizeLater}</p>}
            {verdict && (
              <p className="text-sm text-warning">
                {forced ? t.forcedVerdict(verdict) : t.verdict(verdict)}
              </p>
            )}
            {/* Hermes's catalog notes explain `hermes mcp login`: the sign-in is already done here. */}
            {item.kind === "mcp" && item.entry.post_install && !signIn && (
              <p className="whitespace-pre-line text-sm text-muted-foreground">{item.entry.post_install}</p>
            )}
          </CardContent>
          <CardFooter>
            <Button onClick={onDone}>{t.done}</Button>
          </CardFooter>
        </Card>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const keys = reg ? [...reg.env.map((e) => e.name), ...(reg.bearer ? ["bearer_token"] : [])] : env;
            add.mutate(envValues(Object.fromEntries(keys.map((k) => [k, String(f.get(k) ?? "")]))));
          }}
        >
          <FieldGroup>
            {env.length > 0 && (
              <FieldSet>
                <FieldLegend variant="label">{t.configuration}</FieldLegend>
                {env.map((k) => (
                  <Input
                    key={k}
                    name={k}
                    required
                    placeholder={k}
                    aria-label={k}
                    inputMode={isUrlEnvName(k) ? "url" : undefined}
                    autoComplete="off"
                    onBlur={(e) => (e.currentTarget.value = envValue(k, e.currentTarget.value))}
                  />
                ))}
              </FieldSet>
            )}
            {reg?.transport === "stdio" && (
              <Alert>
                <AlertDescription>
                  {t.stdioBefore}{" "}
                  <code className="break-all">{reg.command}</code>
                  {t.stdioAfter}
                </AlertDescription>
              </Alert>
            )}
            {reg && reg.env.length > 0 && (
              <FieldSet>
                <FieldLegend variant="label">{t.configuration}</FieldLegend>
                {reg.env.map((e) => (
                  <Field key={e.name}>
                    <FieldLabel htmlFor={`env-${e.name}`}>
                      {e.name}
                      {e.required && <RequiredMark />}
                    </FieldLabel>
                    <Input
                      id={`env-${e.name}`}
                      name={e.name}
                      required={e.required}
                      type={e.secret ? "password" : "text"}
                      inputMode={isUrlEnvName(e.name) ? "url" : undefined}
                      autoComplete="off"
                      onBlur={(ev) => (ev.currentTarget.value = envValue(e.name, ev.currentTarget.value))}
                     
                    />
                    {e.description && <FieldDescription>{e.description}</FieldDescription>}
                  </Field>
                ))}
              </FieldSet>
            )}
            {reg?.bearer && (
              <Field>
                <FieldLabel htmlFor="bearer_token">{t.token}</FieldLabel>
                <Input id="bearer_token" name="bearer_token" type="password" required autoComplete="off" />
                <FieldDescription>{t.tokenHelp}</FieldDescription>
              </Field>
            )}
            {probe && (
              <Field orientation="horizontal">
                <Checkbox id="oauth" checked={oauth} disabled={detected.isPending || !!declared} onCheckedChange={(v) => setOauth(v === true)} />
                <FieldContent>
                  <FieldLabel htmlFor="oauth" className="font-normal">
                    {t.oauth}
                  </FieldLabel>
                  {detected.data?.oauth && <FieldDescription>{t.oauthDetected}</FieldDescription>}
                </FieldContent>
              </Field>
            )}
            {signIn && (
              <>
                <p className="text-sm text-muted-foreground">{t.signInNext}</p>
                <OAuthClientFields
                  redirectUri={declared?.redirectUri ?? `${window.location.origin}/api/mcp-oauth/callback/${encodeURIComponent(serverName)}`}
                  value={client}
                  onChange={setClient}
                  required={needsOwnClient(add.error)}
                  disabled={add.isPending}
                />
              </>
            )}

            {isMcp && (
              <Field>
                <FieldLabel htmlFor="integration-type">
                  {i.type}
                  <RequiredMark />
                </FieldLabel>
                <IntegrationTypeSelect id="integration-type" value={type} onValueChange={setType} />
              </Field>
            )}

            {perAgent && (
              <AgentTargets
                legend={isMcp ? t.enableForAgents : t.installForAgents}
                hint={isMcp ? t.defaultProfile : undefined}
                value={targets}
                onChange={setTargets}
                withoutDefault={isMcp}
                locked={item.kind === "skill" ? owners.get(item.name) : undefined}
              />
            )}

            <Field orientation="horizontal">
              <Button type="submit" disabled={add.isPending || (item.kind === "skill" && targets.length === 0)}>
                {add.isPending ? (authorize.status ?? progress ?? "…") : declared ? t.authorizeAgain : c.add}
              </Button>
              <ErrorText error={add.error} />
            </Field>
          </FieldGroup>
        </form>
      )}
    </div>
  );
}
