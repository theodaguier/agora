import { soulTemplate } from "@agora/core";
import { languageLabel } from "@/lib/languages";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { BotIcon, BuildingIcon, CheckCircleIcon, GlobeIcon, PlugIcon, SearchIcon, type IconComponent } from "@/components/icons";
import { useMemo, useState, type ReactNode } from "react";
import { AgentAvatar } from "@/components/AgentAvatar";
import { type AvatarShape } from "@/lib/agent-avatar";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { ColorRow, ShapeRow } from "@/components/admin/AvatarPicker";
import { avatarColors } from "@/lib/agent-avatar";
import { SearchRow } from "@/components/Pickers";
import { ModelLogo } from "@/components/ProviderLogo";
import { AuthHeader } from "@/components/auth/AuthScreen";
import { SettingsCard, SettingsField, SettingsItem, SettingsPage, SettingsSection } from "@/components/settings/parts";
import { api, ApiError } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { setupQuery } from "@/lib/org";
import { adminAgentsQuery, agentsQuery } from "@/lib/queries";
import { defineMessages, getLocale, setLocale, tr, useT } from "@/i18n";
import { common } from "@agora/core/i18n";
import { cn } from "@/lib/utils";

type Step = "welcome" | "account" | "provider" | "agent" | "done";
const STEPS: Step[] = ["welcome", "account", "provider", "agent"];
const STEP_ICONS: IconComponent[] = [GlobeIcon, BuildingIcon, PlugIcon, BotIcon];

type Provider = { slug: string; name: string; keyEnv: string | null; configured: boolean; models: string[] };
type Providers = { current: { provider: string; model: string }; providers: Provider[] };
type Prefs = { locale: "fr" | "en"; timezone: string };
type CreatedAgent = { id: string; name: string; shape: AvatarShape; color: string };

const errorText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : tr(common).unknownError);

const messages = defineMessages({
  en: {
    progress: (step: number, total: number) => `Step ${step} of ${total}`,
    welcomeTitle: "Welcome to Agora",
    welcomeText: "Your agents, in a messenger, for your whole team. A few settings and you're good to go.",
    language: "Language",
    languageHint: "Language of the interface and the default language of the agents; everyone can pick their own.",
    timezone: "Time zone",
    searchTimezone: "Search for a time zone",
    timezoneHint: "Used for dates and for the overnight window of automatic updates.",
    start: "Get started",
    accountTitle: "Your organization",
    accountText: "You'll be the administrator: you'll then invite your team and set up the agents.",
    setupCode: "Installation code",
    setupCodeHint: "Printed in the server logs at startup. On the server: ./agora setup-code",
    orgName: "Organization name",
    orgNamePlaceholder: "My company",
    firstName: "First name",
    lastName: "Last name",
    title: "Role",
    titlePlaceholder: "Founder, developer…",
    username: "Username",
    usernamePlaceholder: "first.last",
    email: "Email",
    emailPlaceholder: "you@example.com",
    password: "Password",
    passwordPlaceholder: "10 characters minimum",
    confirm: "Confirm password",
    mismatch: "The two passwords don't match.",
    creatingAccount: "Creating account…",
    createAccount: "Create account",
    providerTitle: "AI provider",
    providerText: "The model your agents think with. You can change it later, and pick one per agent.",
    loadingProviders: "Loading the provider list…",
    hermesDown: "Is the agents' engine running?",
    providersError: "The provider list can't be reached right now. Is the agents' engine running?",
    noProviderMatch: "No provider matches.",
    searchProvider: "Search for a provider",
    searchProviderPlaceholder: "Search (OpenAI, Anthropic, Mistral…)",
    configured: "configured",
    change: "Change",
    apiKey: "API key",
    apiKeyPlaceholder: "Paste your key here",
    apiKeyHint: "Checked with the provider, then stored on the server, never in the browser.",
    checkingKey: "Checking key…",
    checkAndSave: "Check and save",
    unverified: "Key saved (the provider couldn't be reached to check it).",
    defaultModel: "Default model",
    searchModel: "Search for a model",
    advancedBaseUrl: "Advanced: API address",
    baseUrlPlaceholder: "https://… (only for a specific endpoint)",
    modelReplies: (reply: string) => `The model replies: “${reply}”`,
    testing: "Testing a real reply…",
    useAndTest: "Use and test",
    later: "Later",
    agentTitle: "Your first agent",
    agentText: "It has its own personality, memory and tools. You'll create more later.",
    name: "Name",
    role: "Its role",
    rolePlaceholder: "E.g. Answers the team's questions, drafts emails, summarizes documents.",
    roleHint: "Becomes its personality (SOUL.md), editable later.",
    showSoul: "See the generated personality",
    creatingProfile: "Creating the agent…",
    createAgent: "Create agent",
    doneTitle: "You're all set",
    doneText: "Invite your team from the settings, and add tools, skills and connectors from the Marketplace.",
    opening: "Opening…",
    talkToAgent: (name: string) => `Talk to ${name}`,
    openAgora: "Open Agora",
    install: "Install Agora",
    steps: ["Language and time zone", "Organization", "AI provider", "First agent"],
    preferences: "Preferences",
    preferencesNote: "The language is used by the interface and the agents; everyone can pick their own. The time zone is used for dates and the overnight window of updates.",
    installation: "Installation",
    organization: "Organization",
    you: "You",
    provider: "Provider",
    model: "Model",
    test: "Test",
    keySaved: "Saved",
    baseUrl: "API address",
    byDefault: "Default",
    identity: "Identity",
    roleSection: "Role",
    personality: "Personality",
    personalityValue: "Generated from the role",
    roleNote: "The role becomes its personality, editable later in the agent's settings.",
    firstAgent: "First agent",
  },
  fr: {
    progress: (step: number, total: number) => `Étape ${step} sur ${total}`,
    welcomeTitle: "Bienvenue sur Agora",
    welcomeText: "Tes agents, en messagerie, pour toute ton équipe. Quelques réglages et c'est parti.",
    language: "Langue",
    languageHint: "Langue de l'interface et langue par défaut des agents ; chacun pourra choisir la sienne.",
    timezone: "Fuseau horaire",
    searchTimezone: "Rechercher un fuseau",
    timezoneHint: "Sert aux dates et à la plage nocturne des mises à jour automatiques.",
    start: "Commencer",
    accountTitle: "Ton organisation",
    accountText: "Tu seras l'administrateur : tu inviteras ensuite ton équipe et configureras les agents.",
    setupCode: "Code d'installation",
    setupCodeHint: "Affiché dans les logs du serveur au démarrage. Sur le serveur : ./agora setup-code",
    orgName: "Nom de l'organisation",
    orgNamePlaceholder: "Mon entreprise",
    firstName: "Prénom",
    lastName: "Nom",
    title: "Rôle",
    titlePlaceholder: "Fondateur, développeur…",
    username: "Username",
    usernamePlaceholder: "prenom.nom",
    email: "E-mail",
    emailPlaceholder: "toi@exemple.com",
    password: "Mot de passe",
    passwordPlaceholder: "10 caractères minimum",
    confirm: "Confirmation",
    mismatch: "Les deux mots de passe ne correspondent pas.",
    creatingAccount: "Création du compte…",
    createAccount: "Créer le compte",
    providerTitle: "Fournisseur d'IA",
    providerText: "Le modèle qui fait réfléchir tes agents. Tu pourras en changer, et en choisir un par agent.",
    loadingProviders: "Chargement de la liste des fournisseurs…",
    hermesDown: "Le moteur des agents tourne-t-il ?",
    providersError: "La liste des fournisseurs est injoignable pour le moment. Le moteur des agents tourne-t-il ?",
    noProviderMatch: "Aucun fournisseur ne correspond.",
    searchProvider: "Rechercher un fournisseur",
    searchProviderPlaceholder: "Rechercher (OpenAI, Anthropic, Mistral…)",
    configured: "configuré",
    change: "Changer",
    apiKey: "Clé API",
    apiKeyPlaceholder: "Colle ta clé ici",
    apiKeyHint: "Vérifiée auprès du fournisseur, puis stockée sur le serveur, jamais dans le navigateur.",
    checkingKey: "Vérification de la clé…",
    checkAndSave: "Vérifier et enregistrer",
    unverified: "Clé enregistrée (le fournisseur n'a pas pu être joint pour la vérifier).",
    defaultModel: "Modèle par défaut",
    searchModel: "Rechercher un modèle",
    advancedBaseUrl: "Avancé : adresse de l'API",
    baseUrlPlaceholder: "https://… (seulement pour un point d'accès particulier)",
    modelReplies: (reply: string) => `Le modèle répond : « ${reply} »`,
    testing: "Test d'une vraie réponse…",
    useAndTest: "Utiliser et tester",
    later: "Plus tard",
    agentTitle: "Ton premier agent",
    agentText: "Il a sa personnalité, sa mémoire et ses outils. Tu en créeras d'autres ensuite.",
    name: "Nom",
    role: "Son rôle",
    rolePlaceholder: "Ex. Répond aux questions de l'équipe, rédige des emails, résume des documents.",
    roleHint: "Devient sa personnalité (SOUL.md), modifiable ensuite.",
    showSoul: "Voir la personnalité générée",
    creatingProfile: "Création de l'agent…",
    createAgent: "Créer l'agent",
    doneTitle: "C'est prêt",
    doneText: "Invite ton équipe depuis les paramètres, et ajoute des outils, skills et connecteurs depuis le Marketplace.",
    opening: "Ouverture…",
    talkToAgent: (name: string) => `Parler à ${name}`,
    openAgora: "Ouvrir Agora",
    install: "Installer Agora",
    steps: ["Langue et fuseau", "Organisation", "Fournisseur d'IA", "Premier agent"],
    preferences: "Préférences",
    preferencesNote: "La langue sert à l'interface et aux agents, chacun pourra choisir la sienne. Le fuseau sert aux dates et à la plage de nuit des mises à jour.",
    installation: "Installation",
    organization: "Organisation",
    you: "Toi",
    provider: "Fournisseur",
    model: "Modèle",
    test: "Essai",
    keySaved: "Enregistrée",
    baseUrl: "Adresse de l'API",
    byDefault: "Par défaut",
    identity: "Identité",
    roleSection: "Rôle",
    personality: "Personnalité",
    personalityValue: "Générée à partir du rôle",
    roleNote: "Le rôle devient sa personnalité, modifiable ensuite dans les réglages de l'agent.",
    firstAgent: "Premier agent",
  },
});

/**
 * First-run wizard: organization, admin account, AI provider, first agent. Figma « Agora v3 · connexion,
 * premiers pas, nouvel agent », Installation: the steps take the sidebar's place (as the settings list),
 * the open step is a column of cards in the panel.
 */
export function Setup() {
  const { data: status } = useQuery(setupQuery);
  // Fresh instance: start from the beginning; otherwise (admin signed in, setup unfinished) resume.
  const [step, setStep] = useState<Step>(() => (status?.needed === false ? "provider" : "welcome"));
  const [prefs, setPrefs] = useState<Prefs>({
    // Starts from the interface language so the wizard and the choice agree.
    locale: getLocale(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris",
  });
  const [agent, setAgent] = useState<CreatedAgent | null>(null);
  const t = useT(messages);
  const index = step === "done" ? STEPS.length : STEPS.indexOf(step);

  return (
    <SidebarProvider className="h-dvh min-h-0 overflow-hidden">
      <div className="flex min-w-0 flex-1 bg-sidebar">
        <Sidebar collapsible="none" className="w-60 shrink-0 max-md:hidden">
          <SidebarContent className="gap-0 px-1 pb-3">
            <SidebarGroup className="pt-3.5">
              <SidebarGroupLabel className="h-auto pb-1 leading-4.25 font-normal text-muted-foreground">{t.install}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu className="gap-px">
                  {STEPS.map((s, i) => {
                    const Icon = i < index ? CheckCircleIcon : STEP_ICONS[i]!;
                    return (
                      <SidebarMenuItem key={s}>
                        <SidebarMenuButton
                          render={<div />}
                          isActive={i === index}
                          aria-current={i === index ? "step" : undefined}
                          className={cn("h-7.5 cursor-default gap-2.5 text-ui data-active:font-normal", i > index && "text-muted-foreground")}
                        >
                          <Icon className={cn(i < index && "text-success")} />
                          <span className="truncate">{t.steps[i]}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
        </Sidebar>
        <main className="my-2 mr-2 flex min-w-0 flex-1 overflow-hidden rounded-lg border bg-background max-md:ml-2">
          <SettingsPage>
            {step !== "done" && <p className="text-ui text-muted-foreground md:hidden">{t.progress(index + 1, STEPS.length)}</p>}
            {step === "welcome" && (
              <Welcome
                prefs={prefs}
                onChange={(p) => {
                  // The organization language applies to the interface too: switch the wizard live.
                  if (p.locale !== prefs.locale) setLocale(p.locale);
                  setPrefs(p);
                }}
                onNext={() => setStep("account")}
              />
            )}
            {step === "account" && <Account prefs={prefs} onBack={() => setStep("welcome")} onNext={() => setStep("provider")} />}
            {step === "provider" && <ProviderStep onNext={() => setStep("agent")} />}
            {step === "agent" && (
              <AgentStep
                orgName={status?.org.name ?? "Agora"}
                locale={status?.org.locale ?? prefs.locale}
                onNext={(created) => {
                  setAgent(created);
                  setStep("done");
                }}
              />
            )}
            {step === "done" && <Done agent={agent} orgName={status?.org.name} />}
          </SettingsPage>
        </main>
      </div>
    </SidebarProvider>
  );
}

/** A step's figure when it isn't an agent: its icon on a tile of the cards' colour. */
function StepIcon({ icon: Icon }: { icon: IconComponent }) {
  return (
    <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-card text-muted-foreground">
      <Icon className="size-6" />
    </div>
  );
}

/** The step's buttons, at the end of the column. */
function Actions({ children }: { children: ReactNode }) {
  return <div className="flex justify-end gap-2">{children}</div>;
}

/** A muted line under a card. */
function Note({ children }: { children: ReactNode }) {
  return <p className="px-1 text-xs text-muted-foreground">{children}</p>;
}

function Welcome(props: { prefs: Prefs; onChange: (p: Prefs) => void; onNext: () => void }) {
  const t = useT(messages);
  const zones = useMemo(() => {
    try {
      return Intl.supportedValuesOf("timeZone");
    } catch {
      return [props.prefs.timezone];
    }
  }, [props.prefs.timezone]);
  return (
    <>
      <AuthHeader media={<AgentAvatar agent={{ avatar: { shape: "bean", color: "#9a7cf0" } }} className="size-14" lively />} title={t.welcomeTitle} text={t.welcomeText} />
      <SettingsSection title={t.preferences}>
        <SettingsCard>
          <DropdownMenu>
            <DropdownMenuTrigger render={<SettingsItem interactive label={t.language} value={languageLabel(props.prefs.locale)} />} />
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuGroup>
                <DropdownMenuRadioGroup value={props.prefs.locale} onValueChange={(v) => props.onChange({ ...props.prefs, locale: v as Prefs["locale"] })}>
                  {(["fr", "en"] as const).map((l) => (
                    <DropdownMenuRadioItem key={l} value={l}>
                      <GlobeIcon />
                      {languageLabel(l)}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <SearchRow
            label={t.timezone}
            options={zones}
            value={props.prefs.timezone}
            onValueChange={(timezone) => props.onChange({ ...props.prefs, timezone })}
            optionLabel={(z) => z.replaceAll("_", " ")}
            placeholder={t.searchTimezone}
          />
        </SettingsCard>
        <Note>{t.preferencesNote}</Note>
      </SettingsSection>
      <Actions>
        <Button onClick={props.onNext}>{t.start}</Button>
      </Actions>
    </>
  );
}

function Account(props: { prefs: Prefs; onBack: () => void; onNext: () => void }) {
  const qc = useQueryClient();
  const t = useT(messages);
  const c = useT(common);
  const [mismatch, setMismatch] = useState(false);
  const create = useMutation({
    mutationFn: (body: Record<string, string>) => api("/setup/account", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: async () => {
      await authClient.getSession({ query: { disableCookieCache: true } });
      await qc.invalidateQueries();
      props.onNext();
    },
    meta: { error: false },
  });

  return (
    <form
      className="flex flex-col gap-8"
      onSubmit={(e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
        if (f.password !== f.confirm) return setMismatch(true);
        setMismatch(false);
        create.mutate({
          orgName: f.orgName!,
          firstName: f.firstName!,
          lastName: f.lastName!,
          title: f.title!,
          username: f.username!,
          email: f.email!,
          password: f.password!,
          setupCode: f.setupCode!,
          locale: props.prefs.locale,
          timezone: props.prefs.timezone,
        });
      }}
    >
      <AuthHeader media={<StepIcon icon={BuildingIcon} />} title={t.accountTitle} text={t.accountText} />
      <SettingsSection title={t.installation}>
        <SettingsCard>
          <SettingsField label={t.setupCode} id="setup-code" name="setupCode" required autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={100} placeholder="XXXX-XXXX-XXXX" autoFocus />
        </SettingsCard>
        <Note>{t.setupCodeHint}</Note>
      </SettingsSection>
      <SettingsSection title={t.organization}>
        <SettingsCard>
          <SettingsField label={t.name} id="setup-org" name="orgName" required placeholder={t.orgNamePlaceholder} />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t.you}>
        <SettingsCard>
          <SettingsField label={t.firstName} id="setup-first" name="firstName" required autoComplete="given-name" placeholder={t.firstName} />
          <SettingsField label={t.lastName} id="setup-last" name="lastName" required autoComplete="family-name" placeholder={t.lastName} />
          <SettingsField label={t.title} id="setup-title" name="title" required maxLength={60} placeholder={t.titlePlaceholder} />
          <SettingsField label={t.username} id="setup-username" name="username" required autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={30} pattern="[a-zA-Z0-9._]{2,30}" placeholder={t.usernamePlaceholder} />
          <SettingsField label={t.email} id="setup-email" name="email" type="email" required autoComplete="email" placeholder={t.emailPlaceholder} />
          <SettingsField label={t.password} id="setup-password" name="password" type="password" required autoComplete="new-password" minLength={10} placeholder={t.passwordPlaceholder} />
          <SettingsField label={t.confirm} id="setup-confirm" name="confirm" type="password" required autoComplete="new-password" minLength={10} aria-invalid={mismatch || undefined} />
        </SettingsCard>
        {mismatch && <FieldError className="px-1">{t.mismatch}</FieldError>}
        {create.error && <FieldError className="px-1">{errorText(create.error)}</FieldError>}
      </SettingsSection>
      <Actions>
        <Button type="button" variant="secondary" onClick={props.onBack}>
          {c.back}
        </Button>
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? t.creatingAccount : t.createAccount}
        </Button>
      </Actions>
    </form>
  );
}

function ProviderStep({ onNext }: { onNext: () => void }) {
  const t = useT(messages);
  const c = useT(common);
  const qc = useQueryClient();
  const providers = useQuery({ queryKey: ["setup", "providers"], queryFn: () => api<Providers>("/setup/providers") });
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Provider | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [tested, setTested] = useState<string | null>(null);

  const pick = (p: Provider) => {
    setSelected(p);
    setModels(p.configured ? p.models : []);
    setModel(p.slug === providers.data?.current.provider ? providers.data.current.model : (p.models[0] ?? ""));
    setApiKey("");
    setTested(null);
  };
  const saveKey = useMutation({
    mutationFn: () => api<{ models: string[]; unverified: boolean }>("/setup/provider", { method: "POST", body: JSON.stringify({ slug: selected!.slug, apiKey }) }),
    onSuccess: (r) => {
      setModels(r.models);
      setModel(r.models[0] ?? "");
      // The provider now shows as configured.
      qc.invalidateQueries({ queryKey: ["setup", "providers"] });
    },
    meta: { error: false },
  });
  const apply = useMutation({
    mutationFn: async () => {
      await api("/setup/model", { method: "POST", body: JSON.stringify({ slug: selected!.slug, model, ...(baseUrl ? { baseUrl } : {}) }) });
      return api<{ reply: string }>("/setup/test", { method: "POST" });
    },
    onSuccess: (r) => {
      setTested(r.reply);
      qc.invalidateQueries({ queryKey: ["setup", "providers"] });
    },
    meta: { error: false },
  });

  const list = (providers.data?.providers ?? []).filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  const needsKey = !!selected && !models.length;
  const error = saveKey.error ?? apply.error;
  // One primary at a time: save the key, then try the model, then go on.
  const primary = needsKey
    ? { label: saveKey.isPending ? t.checkingKey : t.checkAndSave, disabled: !apiKey.trim() || saveKey.isPending, run: () => saveKey.mutate() }
    : selected && !tested
      ? { label: apply.isPending ? t.testing : t.useAndTest, disabled: !model || apply.isPending, run: () => apply.mutate() }
      : { label: c.continue, disabled: !tested, run: onNext };

  return (
    <form
      className="flex flex-col gap-8"
      onSubmit={(e) => {
        e.preventDefault();
        if (!primary.disabled) primary.run();
      }}
    >
      <AuthHeader media={<StepIcon icon={PlugIcon} />} title={t.providerTitle} text={t.providerText} />
      {providers.isPending && (
        <SettingsCard>
          {[0, 1, 2].map((i) => (
            <SettingsItem key={i} label={<Skeleton className="h-4 w-32" />} aria-label={t.loadingProviders} />
          ))}
        </SettingsCard>
      )}
      {providers.error && (
        <div className="flex items-center gap-3">
          <p className="flex-1 text-ui text-muted-foreground" title={errorText(providers.error)}>
            {t.providersError}
          </p>
          <Button type="button" variant="secondary" size="sm" disabled={providers.isFetching} onClick={() => void providers.refetch()}>
            {c.retry}
          </Button>
        </div>
      )}

      {providers.data && !selected && (
        <div className="flex flex-col gap-2.5">
          <InputGroup>
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput value={q} onChange={(e) => setQ(e.target.value)} aria-label={t.searchProvider} placeholder={t.searchProviderPlaceholder} />
          </InputGroup>
          {list.length ? (
            <SettingsCard className="max-h-96 overflow-y-auto">
              {list.map((p) => (
                <SettingsItem key={p.slug} label={p.name} value={p.configured ? t.configured : undefined} valueTone="success" onClick={() => pick(p)} />
              ))}
            </SettingsCard>
          ) : (
            <Note>{t.noProviderMatch}</Note>
          )}
        </div>
      )}

      {selected && (
        <>
          <SettingsSection title={t.provider}>
            <SettingsCard>
              <SettingsItem label={t.provider} value={selected.name} title={t.change} onClick={() => setSelected(null)} />
              {needsKey ? (
                <SettingsField label={t.apiKey} id="setup-key" type="password" autoComplete="off" autoFocus value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={t.apiKeyPlaceholder} />
              ) : (
                <SettingsItem label={t.apiKey} value={t.keySaved} valueTone="success" />
              )}
            </SettingsCard>
            <Note>{saveKey.data?.unverified ? t.unverified : t.apiKeyHint}</Note>
          </SettingsSection>
          {models.length > 0 && (
            <SettingsSection title={t.model}>
              <SettingsCard>
                <SearchRow
                  label={t.defaultModel}
                  options={models}
                  value={model}
                  onValueChange={(m) => {
                    setModel(m);
                    setTested(null);
                  }}
                  icon={(m) => <ModelLogo model={m} provider={selected.slug} />}
                  placeholder={t.searchModel}
                />
                <SettingsField
                  label={t.baseUrl}
                  id="setup-base-url"
                  align="end"
                  value={baseUrl}
                  onChange={(e) => {
                    setBaseUrl(e.target.value);
                    setTested(null);
                  }}
                  placeholder={t.byDefault}
                />
              </SettingsCard>
            </SettingsSection>
          )}
          {tested && (
            <SettingsSection title={t.test}>
              <SettingsCard>
                <SettingsItem media={<CheckCircleIcon className="size-4 text-success" />} label={t.modelReplies(tested)} />
              </SettingsCard>
            </SettingsSection>
          )}
        </>
      )}
      {error && <FieldError className="px-1">{errorText(error)}</FieldError>}

      <Actions>
        <Button type="button" variant="secondary" onClick={onNext}>
          {t.later}
        </Button>
        <Button type="submit" disabled={primary.disabled}>
          {primary.label}
        </Button>
      </Actions>
    </form>
  );
}

function AgentStep(props: { orgName: string; locale: "fr" | "en"; onNext: (agent: CreatedAgent | null) => void }) {
  const t = useT(messages);
  const qc = useQueryClient();
  const [name, setName] = useState("Assistant");
  const [shape, setShape] = useState<AvatarShape>("bean");
  const [color, setColor] = useState(avatarColors[3]!);
  const [role, setRole] = useState("");
  const [soulOpen, setSoulOpen] = useState(false);
  const create = useMutation({
    mutationFn: () =>
      api<{ id: string }>("/setup/agent", { method: "POST", body: JSON.stringify({ name, role, avatarShape: shape, avatarColor: color }) }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: agentsQuery.queryKey });
      qc.invalidateQueries({ queryKey: adminAgentsQuery.queryKey });
      props.onNext({ id: r.id, name: name.trim(), shape, color });
    },
    meta: { error: false },
  });

  return (
    <form
      className="flex flex-col gap-8"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() && !create.isPending) create.mutate();
      }}
    >
      <AuthHeader media={<AgentAvatar agent={{ avatar: { shape, color } }} className="size-14" lively />} title={t.agentTitle} text={t.agentText} />
      <SettingsSection title={t.identity}>
        <SettingsCard>
          <SettingsField label={t.name} id="agent-name" align="end" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <ShapeRow shape={shape} color={color} onChange={setShape} />
          <ColorRow shape={shape} color={color} onChange={setColor} />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t.roleSection}>
        <SettingsCard>
          <SettingsField label={t.role} id="agent-role" multiline value={role} onChange={(e) => setRole(e.target.value)} placeholder={messages[props.locale].rolePlaceholder} />
          <SettingsItem label={t.personality} value={t.personalityValue} onClick={() => setSoulOpen(true)} />
        </SettingsCard>
        <Note>{t.roleNote}</Note>
      </SettingsSection>
      {create.error && <FieldError className="px-1">{errorText(create.error)}</FieldError>}
      <Actions>
        <Button type="button" variant="secondary" onClick={() => props.onNext(null)}>
          {t.later}
        </Button>
        <Button type="submit" disabled={!name.trim() || create.isPending}>
          {create.isPending ? t.creatingProfile : t.createAgent}
        </Button>
      </Actions>
      <Dialog open={soulOpen} onOpenChange={setSoulOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{t.personality}</DialogTitle>
          </DialogHeader>
          <pre className="max-h-96 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs whitespace-pre-wrap text-muted-foreground">
            {soulTemplate({ name: name || "Assistant", org: props.orgName, locale: props.locale, role })}
          </pre>
        </DialogContent>
      </Dialog>
    </form>
  );
}

function Done({ agent, orgName }: { agent: CreatedAgent | null; orgName?: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const t = useT(messages);
  const providers = useQuery({ queryKey: ["setup", "providers"], queryFn: () => api<Providers>("/setup/providers") });
  const finish = useMutation({
    mutationFn: () => api("/setup/complete", { method: "POST" }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["setup"] });
      navigate(agent ? { to: "/a/$agentId", params: { agentId: agent.id } } : { to: "/" });
    },
    meta: { error: false },
  });
  const model = providers.data?.current.model;
  return (
    <>
      <AuthHeader media={agent ? <AgentAvatar agent={{ avatar: { shape: agent.shape, color: agent.color } }} className="size-14" lively /> : <StepIcon icon={CheckCircleIcon} />} title={t.doneTitle} text={t.doneText} />
      <SettingsCard>
        {orgName && <SettingsItem label={t.organization} value={orgName} />}
        {model && <SettingsItem label={t.defaultModel} value={model} />}
        {agent && <SettingsItem label={t.firstAgent} value={agent.name} />}
      </SettingsCard>
      {finish.error && <FieldError className="px-1">{errorText(finish.error)}</FieldError>}
      <Actions>
        <Button onClick={() => finish.mutate()} disabled={finish.isPending}>
          {finish.isPending ? t.opening : agent ? t.talkToAgent(agent.name) : t.openAgora}
        </Button>
      </Actions>
    </>
  );
}
