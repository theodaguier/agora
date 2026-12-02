import { envValue, guessIntegrationType, isUrlEnvName, type IntegrationType } from "@agora/core";
import { common } from "@agora/core/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import * as Linking from "expo-linking";
import { Redirect, Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Alert, Button, Card, LinkButton, Typography } from "heroui-native";
import { useState } from "react";
import { View } from "react-native";
import { AdminGate, ErrorAlert, FormField, FormInput, SettingsScroll, Section, SwitchRow } from "@/components/admin/ui";
import { confirmAction } from "@/components/confirm-action";
import { AgentTargets } from "@/components/marketplace/agent-targets";
import { OAuthClientFields } from "@/components/marketplace/oauth-client-fields";
import { EMPTY_OAUTH_CLIENT, needsOwnClient, oauthClientOf } from "@/components/marketplace/oauth-client";
import { IntegrationTypeSection } from "@/components/marketplace/integration-type";
import { ItemTile } from "@/components/marketplace/item-row";
import { RestartBanner } from "@/components/marketplace/restart-banner";
import { useSkillOwners } from "@/components/marketplace/use-market";
import { adminAgentsQuery } from "@/lib/agents-admin";
import { api, ApiError, apiUrl } from "@/lib/api";
import { withTap } from "@/lib/haptics";
import { defineMessages, tr } from "@/lib/i18n";
import { flagRestart, marketplaceHref, openedItem, useMcpOAuth, waitAction, type Item } from "@/lib/marketplace";
import type { McpRequest } from "@/lib/types";

/* apps/web/src/components/marketplace/AddSheet.tsx, as a form sheet. */

const t = defineMessages({
  en: {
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
    signInNext: "Adding it opens the browser to sign in to the service and allow access.",
    authorizing: "Waiting for your sign-in…",
    authorizeAgain: "Sign in",
    signedIn: "Connected. Restart Hermes (banner above) so agents load it.",
    authorizeLater: "This server asks for a sign-in: authorize it from Installed › Reconfigure.",
    enableForAgents: "Enable for agents",
    installForAgents: "Install for agents",
    defaultProfile: "The default profile (Server admin) has access automatically.",
    website: "View the page",
  },
  fr: {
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
    signInNext: "L'ajout ouvre le navigateur pour te connecter au service et autoriser l'accès.",
    authorizing: "En attente de ta connexion…",
    authorizeAgain: "Se connecter",
    signedIn: "Connecté. Redémarre Hermes (bandeau ci-dessus) pour que les agents le chargent.",
    authorizeLater: "Ce serveur demande une connexion : autorise-le depuis Installés › Reconfigurer.",
    enableForAgents: "Activer pour les agents",
    installForAgents: "Installer pour les agents",
    defaultProfile: "Le profil par défaut (Admin Serveur) y a accès automatiquement.",
    website: "Voir la page",
  },
});

const envName = (e: string | { name: string }) => (typeof e === "string" ? e : e.name);

export default function AddScreen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const item = openedItem(key);
  return (
    <>
      {/* Its name is the sheet's heading, under its tile: not repeated in the header. */}
      <Stack.Screen options={{ title: "" }} />
      {/* Opened from the list only: after a reload, the item is gone. */}
      <AdminGate>{item ? <AddItem item={item} /> : <Redirect href={marketplaceHref} />}</AdminGate>
    </>
  );
}

function AddItem({ item }: { item: Item }) {
  const c = tr(common);
  const qc = useQueryClient();
  const router = useRouter();
  const { data: agents = [] } = useQuery(adminAgentsQuery);
  const agentName = new Map(agents.map((a) => [a.id, a.name]));
  // Every bot gets it unless unticked (connectors: the server gives it to all, see enableMcpForAllAgents).
  const [excluded, setExcluded] = useState<string[]>([]);
  const { owners } = useSkillOwners();
  const [progress, setProgress] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<string | null>(null);
  const [forced, setForced] = useState(false);
  const env = item.kind === "mcp" ? item.entry.required_env.map(envName) : [];
  const reg = item.kind === "registry" ? item.server : null;
  const [values, setValues] = useState<Record<string, string>>({});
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
  const [client, setClient] = useState(EMPTY_OAUTH_CLIENT);
  // Installed in Hermes, sign-in still to do: a new attempt (own OAuth client) only authorizes.
  const [declared, setDeclared] = useState<McpRequest | null>(null);
  const [authorizeLater, setAuthorizeLater] = useState(false);
  const perAgent = item.kind !== "plugin";
  const installedOn = item.kind === "skill" ? (owners.get(item.name) ?? []) : [];
  const choosable = agents.filter((a) => !(isMcp && a.hermesProfile === "default") && !installedOn.includes(a.id));
  const targets = choosable.filter((a) => !excluded.includes(a.id)).map((a) => a.id);
  const setTargets = (ids: string[]) => setExcluded(choosable.filter((a) => !ids.includes(a.id)).map((a) => a.id));
  const [type, setType] = useState<IntegrationType>(("type" in item && item.type) || guessIntegrationType(item.name, item.description));
  const set = (k: string, v: string) => setValues((xs) => ({ ...xs, [k]: v }));
  // An address typed without its scheme gets https:// when the field is left.
  const complete = (k: string) => setValues((xs) => (xs[k] ? { ...xs, [k]: envValue(k, xs[k]) } : xs));

  /** Installed, the connector went to every bot: off again for those unticked. */
  const enableFor = async (server: string) => {
    for (const id of excluded) {
      setProgress(t.disablingFor(agentName.get(id)));
      await api(`/admin/hermes/agents/${id}/mcp/${server}`, { method: "PUT", body: JSON.stringify({ enabled: false }) });
    }
    flagRestart();
  };

  /**
   * OAuth sign-in in the app, as for a connector a bot asks for: the server installed by
   * Hermes is reopened as a request, declared again with our callback, then authorized.
   */
  const installAndSignIn = async (installInHermes: () => Promise<unknown>) => {
    let req = declared;
    if (!req) {
      await installInHermes();
      req = await api<McpRequest>(`/mcp-requests/reconfigure/${encodeURIComponent(serverName)}`, { method: "POST" });
      setDeclared(req);
    }
    const oauth_client = oauthClientOf(client);
    const id = req.id;
    setProgress(t.authorizing);
    await authorize.authorize(id, () =>
      api(`/mcp-requests/${id}/install`, { method: "POST", body: JSON.stringify({ auth: "oauth", ...(oauth_client && { oauth_client }) }) }),
    );
  };

  const add = useMutation({
    mutationFn: async () => {
      if (isMcp && signIn) {
        await installAndSignIn(async () => {
          if (item.kind === "mcp") {
            setProgress(t.installingConnector);
            const envValues = Object.fromEntries(env.map((k) => [k, values[k] ?? ""]));
            await api("/admin/hermes/mcp/catalog/install", { method: "POST", body: JSON.stringify({ name: item.name, env: envValues, type }) });
          } else {
            setProgress(t.installingServer);
            const envValues = Object.fromEntries(reg!.env.map((e) => [e.name, values[e.name] ?? ""]).filter(([, v]) => v));
            await api("/admin/hermes/mcp/registry/install", { method: "POST", body: JSON.stringify({ id: reg!.id, env: envValues, oauth: true, type }) });
          }
          await enableFor(serverName);
        });
      } else if (item.kind === "mcp") {
        setProgress(t.installingConnector);
        const envValues = Object.fromEntries(env.map((k) => [k, values[k] ?? ""]));
        await api("/admin/hermes/mcp/catalog/install", { method: "POST", body: JSON.stringify({ name: item.name, env: envValues, type }) });
        await enableFor(item.name);
      } else if (item.kind === "registry") {
        setProgress(t.installingServer);
        const bearer_token = values.bearer_token;
        const envValues = Object.fromEntries(item.server.env.map((e) => [e.name, values[e.name] ?? ""]).filter(([, v]) => v));
        const res = await api<{ oauth?: boolean }>("/admin/hermes/mcp/registry/install", {
          method: "POST",
          body: JSON.stringify({ id: item.server.id, env: envValues, type, ...(bearer_token ? { bearer_token } : {}) }),
        });
        await enableFor(item.server.hermesName);
        // The server asked for a sign-in after all (unseen when the screen opened): authorized from Installed.
        if (res.oauth) setAuthorizeLater(true);
      } else if (item.kind === "skill") {
        let force = false;
        for (const id of targets) {
          setProgress(t.installingFor(agentName.get(id)));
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
    onSuccess: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
    onSettled: () => {
      setProgress(null);
      qc.invalidateQueries({ queryKey: ["hermes"] });
      // The "/" menu lists the bots' skills and connectors.
      qc.invalidateQueries({ queryKey: ["commands"] });
    },
  });

  // Required fields, as the web form's `required` inputs.
  const missing =
    env.some((k) => !values[k]?.trim()) ||
    !!reg?.env.some((e) => e.required && !values[e.name]?.trim()) ||
    (!!reg?.bearer && !values.bearer_token?.trim()) ||
    (item.kind === "skill" && targets.length === 0);
  const url = (item.kind === "skill" || item.kind === "registry") && item.url;
  const code = (text: string) => <Typography.Code>{text}</Typography.Code>;

  return (
    <SettingsScroll>
      <View className="flex-row items-center gap-4 px-1">
        <ItemTile item={item} size="lg" />
        <View className="min-w-0 flex-1 gap-0.5">
          <Typography.Heading type="h4" numberOfLines={2}>
            {item.name}
          </Typography.Heading>
          <Typography.Paragraph type="body-sm" color="muted">
            {item.kind === "mcp" && t.mcpSubtitle}
            {reg && t.registrySubtitle(reg.transport === "remote")}
            {item.kind === "skill" && t.skillSubtitle(item.source)}
            {item.kind === "plugin" && t.pluginSubtitle}
          </Typography.Paragraph>
        </View>
      </View>
      {!!item.description && <Typography.Paragraph className="px-1">{item.description}</Typography.Paragraph>}
      {url && (
        <LinkButton size="sm" accessibilityRole="link" className="-mt-4 self-start px-1" onPress={withTap(() => Linking.openURL(url))}>
          <LinkButton.Label className="text-link">{t.website}</LinkButton.Label>
        </LinkButton>
      )}

      {add.isSuccess ? (
        <>
          <RestartBanner />
          <Card>
            <Card.Body className="gap-2">
              <Typography.Paragraph>{item.kind === "skill" ? t.skillInstalled : signIn ? t.signedIn : t.added}</Typography.Paragraph>
              {authorizeLater && (
                <Typography.Paragraph type="body-sm" color="muted">
                  {t.authorizeLater}
                </Typography.Paragraph>
              )}
              {verdict && (
                <Alert status="warning">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Description>{forced ? t.forcedVerdict(verdict) : t.verdict(verdict)}</Alert.Description>
                  </Alert.Content>
                </Alert>
              )}
              {/* Hermes's catalog notes explain `hermes mcp login`: the sign-in is already done here. */}
              {item.kind === "mcp" && !!item.entry.post_install && !signIn && (
                <Typography.Paragraph type="body-sm" color="muted">
                  {item.entry.post_install}
                </Typography.Paragraph>
              )}
            </Card.Body>
            <Card.Footer>
              <Button onPress={withTap(() => router.back())}>{t.done}</Button>
            </Card.Footer>
          </Card>
        </>
      ) : (
        <>
          {env.length > 0 && (
            <View className="gap-3">
              <Typography.Paragraph type="body-sm" color="muted" className="px-4">
                {t.configuration}
              </Typography.Paragraph>
              {env.map((k) => (
                <FormField key={k} label={k} required>
                  <FormInput
                    value={values[k] ?? ""}
                    onChangeText={(v) => set(k, v)}
                    onBlur={() => complete(k)}
                    keyboardType={isUrlEnvName(k) ? "url" : undefined}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </FormField>
              ))}
            </View>
          )}
          {reg?.transport === "stdio" && (
            <Alert status="warning">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Description>
                  {t.stdioBefore} {code(reg.command ?? "")}
                  {t.stdioAfter}
                </Alert.Description>
              </Alert.Content>
            </Alert>
          )}
          {reg && reg.env.length > 0 && (
            <View className="gap-3">
              <Typography.Paragraph type="body-sm" color="muted" className="px-4">
                {t.configuration}
              </Typography.Paragraph>
              {reg.env.map((e) => (
                <FormField key={e.name} label={e.name} required={e.required} help={e.description || undefined}>
                  <FormInput
                    value={values[e.name] ?? ""}
                    onChangeText={(v) => set(e.name, v)}
                    onBlur={() => complete(e.name)}
                    keyboardType={isUrlEnvName(e.name) ? "url" : undefined}
                    secureTextEntry={e.secret}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </FormField>
              ))}
            </View>
          )}
          {reg?.bearer && (
            <FormField label={t.token} required help={t.tokenHelp}>
              <FormInput
                value={values.bearer_token ?? ""}
                onChangeText={(v) => set("bearer_token", v)}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
              />
            </FormField>
          )}
          {probe && (
            <Section footer={detected.data?.oauth ? t.oauthDetected : undefined}>
              <SwitchRow title={t.oauth} value={oauth} onChange={setOauth} disabled={detected.isPending || !!declared} />
            </Section>
          )}
          {signIn && (
            <View className="gap-3">
              <Typography.Paragraph type="body-sm" color="muted" className="px-4">
                {t.signInNext}
              </Typography.Paragraph>
              <OAuthClientFields
                redirectUri={declared?.redirectUri ?? apiUrl(`/mcp-oauth/callback/${encodeURIComponent(serverName)}`)}
                value={client}
                onChange={setClient}
                required={needsOwnClient(add.error)}
                disabled={add.isPending}
              />
            </View>
          )}

          {isMcp && (
            <IntegrationTypeSection value={type} onChange={setType} />
          )}

          {perAgent && (
            <AgentTargets
              legend={isMcp ? t.enableForAgents : t.installForAgents}
              hint={isMcp ? t.defaultProfile : undefined}
              value={targets}
              onChange={setTargets}
              withoutDefault={isMcp}
              installed={item.kind === "skill" ? owners.get(item.name) : undefined}
            />
          )}

          <ErrorAlert error={add.error} />
          <Button size="lg" isDisabled={add.isPending || missing} onPress={withTap(() => add.mutate())}>
            {add.isPending ? (authorize.status ?? progress ?? "…") : declared ? t.authorizeAgain : c.add}
          </Button>
        </>
      )}
    </SettingsScroll>
  );
}
