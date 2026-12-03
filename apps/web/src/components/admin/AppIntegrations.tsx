import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { IntegrationType } from "@agora/core";
import { common } from "@agora/core/i18n";
import { confirmAction } from "@/lib/confirm";
import { FormLabel } from "@/components/FormLabel";
import { IntegrationTile } from "@/components/marketplace/IntegrationType";
import { StatusLine } from "@/components/views/block";
import { Button } from "@/components/ui/button";
import { PaneBody, PaneHeader, paneRow, RowText, TwoPane } from "@/components/TwoPane";
import { IdentityHeader, SettingsCard, SettingsItem, SettingsPage, useSettingsSelection } from "@/components/settings/parts";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { defineMessages, useT } from "@/i18n";
import { api, type AppIntegration } from "@/lib/api";
import { brandsQuery } from "@/lib/queries";
import { ErrorText, LoadError, Loading } from "./ui";

type Id = AppIntegration["id"];
/** `optional`: may stay empty (Resend's receiving, for instance). */
type FieldSpec = { name: string; secret?: boolean; optional?: boolean };

/** Each integration: its brand (for the logo), its fields, where to get them. */
const SPECS: Record<Id, { name: string; domain: string; type: IntegrationType; docs: string; fields: FieldSpec[] }> = {
  resend: {
    name: "Resend",
    domain: "resend.com",
    type: "mail",
    docs: "https://resend.com/api-keys",
    fields: [
      { name: "apiKey", secret: true },
      { name: "from" },
      { name: "inboundDomain", optional: true },
      { name: "webhookSecret", secret: true, optional: true },
      { name: "inboundApiKey", secret: true, optional: true },
    ],
  },
  logodev: {
    name: "logo.dev",
    domain: "logo.dev",
    type: "other",
    docs: "https://www.logo.dev/dashboard/api-keys",
    fields: [{ name: "publishableKey" }],
  },
  googlemaps: {
    name: "Google Maps",
    domain: "google.com",
    type: "other",
    docs: "https://console.cloud.google.com/google/maps-apis/credentials",
    fields: [{ name: "mapsKey", secret: true }],
  },
  github: {
    name: "GitHub",
    domain: "github.com",
    type: "code",
    docs: "https://github.com/settings/personal-access-tokens/new",
    fields: [{ name: "token", secret: true }],
  },
};

const messages = defineMessages({
  en: {
    title: "Integrations",
    intro: "Services Agora itself runs on. Your agents' connectors are set in each agent.",
    services: "Services",
    purpose: {
      resend: "Sends invitation and password reset emails, receives the mail forwarded to the agents.",
      logodev: "Shows brand logos in conversations and connectors.",
      googlemaps: "Draws the maps of the places agents show.",
      github: "The repositories of projects and code sessions: clones, branches, pull requests.",
    } as Record<Id, string>,
    fields: {
      apiKey: "API key",
      from: "Sender",
      inboundDomain: "Agents' mail domain",
      webhookSecret: "Webhook signing secret",
      inboundApiKey: "Receiving key",
      publishableKey: "Publishable key",
      mapsKey: "API key",
      token: "Access token",
    } as Record<string, string>,
    help: {
      apiKey: "A “Sending access” key is enough to send. To receive the agents' mail, a “Full access” key.",
      from: "Its domain must be verified in Resend.",
      inboundDomain: "Receiving domain set up in Resend, like agents.your-domain.com: each agent gets an address there. Leave empty to receive nothing.",
      inboundApiKey: "Only if the receiving domain is in another Resend account: a « Full access » key of that account. Empty: the API key above.",
      publishableKey: "It's made to be read by the browser.",
      mapsKey: "With the Maps Static API enabled. It stays on the server.",
      token: "A fine-grained token with Contents, Pull requests, Issues and Commit statuses, on the repositories Agora may use.",
    } as Record<string, string>,
    webhookHelp: (url: string) => `From the Resend webhook sending “email.received” to ${url}.`,
    connected: "Connected",
    fromEnv: "From the environment",
    connect: "Connect",
    edit: "Edit",
    more: (name: string) => `More actions for ${name}`,
    disconnect: "Disconnect",
    disconnectTitle: (name: string) => `Disconnect ${name}?`,
    disconnectText: {
      resend: "Invitation links will only be shown to the admin, and password reset emails won't be sent anymore.",
      logodev: "Conversations and connectors show generic icons again.",
      googlemaps: "Maps of places fall back to a plain base map.",
      github: "Projects and code sessions won't reach your repositories anymore.",
    } as Record<Id, string>,
    envNote: "The server's environment variables will apply again, if any.",
    dialogTitle: (name: string) => `Connect ${name}`,
    dialogText: "Checked with the service before being saved. Secret keys are stored encrypted.",
    getKey: (name: string) => `Get a key on ${name}`,
    keep: "Leave empty to keep the current key.",
    show: "Show",
    hide: "Hide",
    checking: "Checking…",
    github: {
      installedOn: (accounts: string) => `Installed on ${accounts}.`,
      notInstalled: "Created on GitHub, not installed on any account yet.",
      toInstall: "To install",
      install: "Install",
      addAccount: "Add an account",
      disconnectText: "Projects and code sessions won't reach your repositories anymore. The app stays on GitHub, where you can delete it.",
      title: "Connect GitHub",
      text: "GitHub creates Agora's app, then lets you choose the accounts and repositories it may use. No token to copy.",
      org: "Organization",
      orgHelp: "Its GitHub handle, as in github.com/E-Do-Studio: the app will belong to it and can be installed on it only. Leave empty for your own account.",
      name: "App name",
      nameHelp: "Unique on GitHub.",
      continue: "Continue on GitHub",
      useToken: "Use an access token instead",
    },
  },
  fr: {
    title: "Intégrations",
    intro: "Services sur lesquels Agora s'appuie pour fonctionner. Les connecteurs de tes agents se règlent dans chaque agent.",
    services: "Services",
    purpose: {
      resend: "Envoie les emails d'invitation et de réinitialisation du mot de passe, reçoit les mails transférés aux agents.",
      logodev: "Affiche le logo des marques dans les conversations et les connecteurs.",
      googlemaps: "Dessine la carte des lieux que montrent les agents.",
      github: "Les dépôts des projets et des sessions de code : clones, branches, pull requests.",
    },
    fields: {
      apiKey: "Clé API",
      from: "Expéditeur",
      inboundDomain: "Domaine des mails des agents",
      webhookSecret: "Secret de signature du webhook",
      inboundApiKey: "Clé de réception",
      publishableKey: "Clé publique",
      mapsKey: "Clé API",
      token: "Jeton d'accès",
    },
    help: {
      apiKey: "Une clé « Sending access » suffit pour envoyer. Pour recevoir les mails des agents, une clé « Full access ».",
      from: "Son domaine doit être vérifié dans Resend.",
      inboundDomain: "Domaine de réception configuré dans Resend, du type agents.ton-domaine.com : chaque agent y a une adresse. Laisse vide pour ne rien recevoir.",
      inboundApiKey: "Seulement si le domaine de réception est dans un autre compte Resend : une clé « Full access » de ce compte. Vide : la clé API ci-dessus.",
      publishableKey: "Elle est faite pour être lue par le navigateur.",
      mapsKey: "Avec l'API Maps Static activée. Elle reste sur le serveur.",
      token: "Un jeton fine-grained avec Contents, Pull requests, Issues et Commit statuses, sur les dépôts qu'Agora peut utiliser.",
    },
    webhookHelp: (url: string) => `Celui du webhook Resend qui envoie « email.received » à ${url}.`,
    connected: "Connecté",
    fromEnv: "Via l'environnement",
    connect: "Connecter",
    edit: "Modifier",
    more: (name: string) => `Plus d'actions pour ${name}`,
    disconnect: "Déconnecter",
    disconnectTitle: (name: string) => `Déconnecter ${name} ?`,
    disconnectText: {
      resend: "Les liens d'invitation ne seront plus qu'affichés à l'admin, et les emails de réinitialisation du mot de passe ne partiront plus.",
      logodev: "Les conversations et les connecteurs retrouvent des icônes génériques.",
      googlemaps: "Les cartes des lieux reviennent à un fond de carte simple.",
      github: "Les projets et les sessions de code n'accéderont plus à tes dépôts.",
    },
    envNote: "Les variables d'environnement du serveur s'appliqueront de nouveau, s'il y en a.",
    dialogTitle: (name: string) => `Connecter ${name}`,
    dialogText: "Vérifiée auprès du service avant d'être enregistrée. Les clés secrètes sont stockées chiffrées.",
    getKey: (name: string) => `Obtenir une clé sur ${name}`,
    keep: "Laisse vide pour garder la clé actuelle.",
    show: "Afficher",
    hide: "Masquer",
    checking: "Vérification…",
    github: {
      installedOn: (accounts: string) => `Installée sur ${accounts}.`,
      notInstalled: "Créée sur GitHub, installée sur aucun compte pour l'instant.",
      toInstall: "À installer",
      install: "Installer",
      addAccount: "Ajouter un compte",
      disconnectText: "Les projets et les sessions de code n'accéderont plus à tes dépôts. L'app reste sur GitHub, où tu peux la supprimer.",
      title: "Connecter GitHub",
      text: "GitHub crée l'app d'Agora, puis te laisse choisir les comptes et les dépôts qu'elle peut utiliser. Aucun jeton à copier.",
      org: "Organisation",
      orgHelp: "Son nom GitHub, comme dans github.com/E-Do-Studio : l'app lui appartiendra et ne pourra être installée que sur elle. Laisse vide pour ton propre compte.",
      name: "Nom de l'app",
      nameHelp: "Unique sur GitHub.",
      continue: "Continuer sur GitHub",
      useToken: "Utiliser plutôt un jeton d'accès",
    },
  },
});

export const integrationsQuery = { queryKey: ["admin", "integrations"], queryFn: () => api<AppIntegration[]>("/admin/integrations") };

/** Agora's GitHub App: null until it's created from here. */
type GithubApp = { slug: string; owner: string; url: string; installUrl: string; accounts: string[] } | null;
export const githubAppQuery = { queryKey: ["admin", "github-app"], queryFn: () => api<GithubApp>("/admin/github-app") };

/**
 * Settings › Integrations (admin): the third-party services the app itself uses. Figma « Agora v3 ·
 * réglages » list pages: the services on the left, the selected one on the right, its keys in a card.
 */
export function AppIntegrations() {
  const t = useT(messages);
  const { data, error, isPending } = useQuery(integrationsQuery);
  const githubApp = useQuery(githubAppQuery).data ?? null;
  // `?open=`: the service's id; the first one until another is picked.
  const { open, selected, select } = useSettingsSelection(data?.[0]?.id);
  const integration = data?.find((i) => i.id === selected);

  const list = (
    <>
      <PaneHeader title={t.title} count={data?.length} />
      <PaneBody>
        {isPending ? (
          <Loading />
        ) : error ? (
          <LoadError error={error} />
        ) : (
          <div role="list" className="flex flex-col gap-px">
            {data?.map((i) => {
              const spec = SPECS[i.id];
              return (
                <button key={i.id} type="button" role="listitem" aria-current={selected === i.id || undefined} className={paneRow(selected === i.id)} onClick={() => select(i.id)}>
                  <IntegrationTile type={spec.type} domain={spec.domain} className="size-6 rounded-md [&_img]:size-5 [&_svg]:size-4" />
                  <RowText title={spec.name} preview={t.purpose[i.id]} />
                  <IntegrationState integration={i} app={i.id === "github" ? githubApp : null} />
                </button>
              );
            })}
          </div>
        )}
      </PaneBody>
    </>
  );

  return (
    <TwoPane list={list} detailOpen={!!open} onBack={() => select(undefined)}>
      {integration && <IntegrationPane key={integration.id} integration={integration} app={integration.id === "github" ? githubApp : null} />}
    </TwoPane>
  );
}

/** Where a service stands: connected here, set by the server's environment, or (GitHub's app) still to install. */
function IntegrationState({ integration: i, app }: { integration: AppIntegration; app: GithubApp }) {
  const t = useT(messages);
  if (app && !app.accounts.length) return <StatusLine tone="warning">{t.github.toInstall}</StatusLine>;
  const source = app ? "app" : i.source;
  if (!source) return null;
  return <StatusLine tone={source === "app" ? "success" : "info"}>{source === "app" ? t.connected : t.fromEnv}</StatusLine>;
}

/** A service in the right pane: what it's for, its keys (or GitHub's app and its accounts), disconnecting it. */
function IntegrationPane({ integration: i, app }: { integration: AppIntegration; app: GithubApp }) {
  const t = useT(messages);
  const qc = useQueryClient();
  const spec = SPECS[i.id];
  const [connectingGithub, setConnectingGithub] = useState(false);
  // GitHub without anything set up: through Agora's app first, a token only if asked.
  const [tokenAsked, setTokenAsked] = useState(false);
  const source = app ? "app" : i.source;
  // The project page's repository picker and the code sessions' list of repositories.
  const reposChanged = () => {
    qc.invalidateQueries({ queryKey: ["github"] });
    qc.invalidateQueries({ queryKey: ["code-repos"] });
  };
  const onChange = (list: AppIntegration[]) => {
    qc.setQueryData(integrationsQuery.queryKey, list);
    qc.invalidateQueries({ queryKey: brandsQuery.queryKey });
    reposChanged();
  };
  const removeApp = useMutation({
    mutationFn: () => api(`/admin/github-app`, { method: "DELETE" }),
    onSuccess: () => {
      qc.setQueryData(githubAppQuery.queryKey, null);
      reposChanged();
    },
  });
  const remove = useMutation({
    mutationFn: () => api<AppIntegration[]>(`/admin/integrations/${i.id}`, { method: "DELETE" }),
    onSuccess: onChange,
  });
  const offerApp = i.id === "github" && !app && !i.source;

  return (
    <SettingsPage>
      <IdentityHeader
        media={<IntegrationTile type={spec.type} domain={spec.domain} className="size-14 rounded-xl [&_img]:size-10 [&_svg]:size-7" />}
        name={spec.name}
        line={t.purpose[i.id]}
        action={<IntegrationState integration={i} app={app} />}
      />
      {app ? (
        <SettingsCard>
          <SettingsItem label={app.accounts.length ? t.github.installedOn(app.accounts.join(", ")) : t.github.notInstalled} />
          <SettingsItem label={app.accounts.length ? t.github.addAccount : t.github.install} onClick={() => window.location.assign(app.installUrl)} />
        </SettingsCard>
      ) : (
        <>
          {offerApp && (
            <SettingsCard>
              <SettingsItem label={t.github.title} onClick={() => setConnectingGithub(true)} />
            </SettingsCard>
          )}
          {(!offerApp || tokenAsked) && <IntegrationForm integration={i} onSaved={onChange} />}
        </>
      )}
      {source === "app" && (
        <SettingsCard>
          <SettingsItem
            label={t.disconnect}
            tone="destructive"
            disabled={remove.isPending || removeApp.isPending}
            onClick={async () =>
              (await confirmAction({
                title: t.disconnectTitle(spec.name),
                description: app ? t.github.disconnectText : `${t.disconnectText[i.id]} ${t.envNote}`,
                action: t.disconnect,
              })) && (app ? removeApp.mutate() : remove.mutate())
            }
          />
        </SettingsCard>
      )}
      <Dialog open={connectingGithub} onOpenChange={setConnectingGithub}>
        {connectingGithub && (
          <GithubAppDialog
            onUseToken={() => {
              setConnectingGithub(false);
              setTokenAsked(true);
            }}
          />
        )}
      </Dialog>
    </SettingsPage>
  );
}

/** A service's keys, checked with it before being saved; secrets start empty (only their preview is known). */
function IntegrationForm({ integration, onSaved }: { integration: AppIntegration; onSaved: (list: AppIntegration[]) => void }) {
  const t = useT(messages);
  const c = useT(common);
  const spec = SPECS[integration.id];
  const initial = () => Object.fromEntries(spec.fields.map((f) => [f.name, f.secret ? "" : (integration.values[f.name] ?? "")]));
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [shown, setShown] = useState(false);
  const save = useMutation({
    mutationFn: () => api<AppIntegration[]>(`/admin/integrations/${integration.id}`, { method: "PUT", body: JSON.stringify(values) }),
    onSuccess: (list) => {
      onSaved(list);
      setValues(Object.fromEntries(spec.fields.map((f) => [f.name, f.secret ? "" : (values[f.name] ?? "")])));
    },
    // The form stays on screen: the toast says it was checked and saved.
    meta: { error: false, success: c.saved },
  });
  // A secret already set can stay empty: the server keeps it.
  const required = (f: FieldSpec) => !f.optional && !(f.secret && integration.values[f.name]);
  const valid = spec.fields.every((f) => !required(f) || values[f.name]?.trim());
  const dirty = spec.fields.some((f) => (values[f.name] ?? "") !== (f.secret ? "" : (integration.values[f.name] ?? "")));
  const formId = `integration-${integration.id}`;

  return (
    <form
      id={formId}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save.mutate();
      }}
    >
      <Card>
        <CardContent className="flex flex-col gap-5">
          <p className="text-ui text-muted-foreground">
            {t.dialogText}{" "}
            <a href={spec.docs} target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-foreground">
              {t.getKey(spec.name)}
            </a>
          </p>
          <FieldGroup className="gap-5">
            {spec.fields.map((f) => {
              const id = `${formId}-${f.name}`;
              const props = {
                id,
                className: "font-mono",
                autoComplete: "off",
                spellCheck: false,
                value: values[f.name] ?? "",
                onChange: (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [f.name]: e.target.value })),
              };
              const preview = f.secret ? integration.values[f.name] : undefined;
              return (
                <Field key={f.name}>
                  <FormLabel htmlFor={id} required={required(f)}>
                    {t.fields[f.name]}
                  </FormLabel>
                  {f.secret ? (
                    <InputGroup>
                      <InputGroupInput {...props} type={shown ? "text" : "password"} autoComplete="new-password" />
                      <InputGroupAddon align="inline-end">
                        <InputGroupButton size="sm" onClick={() => setShown((s) => !s)}>
                          {shown ? t.hide : t.show}
                        </InputGroupButton>
                      </InputGroupAddon>
                    </InputGroup>
                  ) : (
                    <Input {...props} />
                  )}
                  <FieldDescription title={preview}>{preview ? t.keep : f.name === "webhookSecret" ? t.webhookHelp(`${window.location.origin}/api/mail/inbound`) : t.help[f.name]}</FieldDescription>
                </Field>
              );
            })}
            <ErrorText error={save.error} />
          </FieldGroup>
        </CardContent>
        {dirty && (
          <CardFooter className="justify-end">
            <Button type="submit" disabled={!valid || save.isPending}>
              {save.isPending ? t.checking : integration.source ? c.save : t.connect}
            </Button>
          </CardFooter>
        )}
      </Card>
    </form>
  );
}

/**
 * Connecting GitHub: GitHub creates Agora's app from its manifest (posted by the browser), then
 * installs it on the accounts chosen there, and comes back to Settings › Integrations.
 */
function GithubAppDialog({ onUseToken }: { onUseToken: () => void }) {
  const t = useT(messages);
  const c = useT(common);
  const [org, setOrg] = useState("");
  const [name, setName] = useState("");
  const appName = name.trim() || defaultAppName(org);
  const start = useMutation({
    mutationFn: () => api<{ action: string; manifest: string }>("/github/app/manifest", { method: "POST", body: JSON.stringify({ org: org.trim(), name: appName }) }),
    onSuccess: ({ action, manifest }) => {
      // GitHub only takes the manifest in a form posted by the browser.
      const form = document.createElement("form");
      form.method = "post";
      form.action = action;
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "manifest";
      input.value = manifest;
      form.append(input);
      document.body.append(form);
      form.submit();
    },
    meta: { error: false },
  });
  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{t.github.title}</DialogTitle>
        <DialogDescription>{t.github.text}</DialogDescription>
      </DialogHeader>
      <form
        id="github-app"
        onSubmit={(e) => {
          e.preventDefault();
          start.mutate();
        }}
      >
        <FieldGroup className="gap-5">
          <Field>
            <FormLabel htmlFor="github-app-org">{t.github.org}</FormLabel>
            <Input id="github-app-org" autoFocus autoComplete="off" spellCheck={false} placeholder="E-Do-Studio" value={org} onChange={(e) => setOrg(e.target.value)} />
            <FieldDescription>{t.github.orgHelp}</FieldDescription>
          </Field>
          <Field>
            <FormLabel htmlFor="github-app-name">{t.github.name}</FormLabel>
            <Input id="github-app-name" autoComplete="off" maxLength={34} placeholder={defaultAppName(org)} value={name} onChange={(e) => setName(e.target.value)} />
            <FieldDescription>{t.github.nameHelp}</FieldDescription>
          </Field>
          <ErrorText error={start.error} />
          <Button type="button" variant="link" className="h-auto self-start p-0 text-muted-foreground" onClick={onUseToken}>
            {t.github.useToken}
          </Button>
        </FieldGroup>
      </form>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>{c.cancel}</DialogClose>
        <Button type="submit" form="github-app" disabled={start.isPending || start.isSuccess}>
          {t.github.continue}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

/** "Agora E-Do-Studio": GitHub app names are unique, 34 characters at most. */
const defaultAppName = (org: string) => `Agora ${org.trim().replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, "").replace(/\/.*$/, "") || window.location.hostname}`.slice(0, 34);
