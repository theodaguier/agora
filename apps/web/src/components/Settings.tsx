import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouteContext, useRouter } from "@tanstack/react-router";
import {
  BotIcon,
  BuildingIcon,
  CalendarClockIcon,
  ChartIcon,
  CheckCircleIcon,
  ArrowLeftIcon,
  CloseIcon,
  FileTextIcon,
  KeyIcon,
  LayersIcon,
  LockIcon,
  MonitorIcon,
  GlobeIcon,
  PaletteIcon,
  BrainIcon,
  PlugIcon,
  RefreshIcon,
  SearchIcon,
  ServerIcon,
  ShieldCheckIcon,
  SlidersIcon,
  SmartphoneIcon,
  UsersIcon,
  type IconComponent,
} from "@/components/icons";
import { toast } from "sonner";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { isSimple } from "@agora/core";
import { common, simple } from "@agora/core/i18n";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Access } from "@/components/admin/Access";
import { AppIntegrations } from "@/components/admin/AppIntegrations";
import { Agents } from "@/components/admin/Agents";
import { Models } from "@/components/admin/Models";
import { OrgSettings } from "@/components/admin/OrgSettings";
import { Loading, RestartProvider, SectionHeader } from "@/components/admin/ui";
import { NewBotsAllTools, RequireTwoFactor } from "@/components/admin/Security";
import { Status } from "@/components/admin/Status";
import { Updates } from "@/components/admin/Updates";
import { Users } from "@/components/admin/Users";
import { Machines } from "@/components/admin/Machines";
import { BrowserSettings } from "@/components/admin/BrowserSettings";
import { Safe } from "@/components/safe/Safe";
import { Appearance } from "@/components/Appearance";
import { MobileApp } from "@/components/MobileApp";
import { IMessageLink } from "@/components/IMessageLink";
import { TwoFactor } from "@/components/TwoFactor";
import { AvailabilityEditor } from "@/components/AvailabilityEditor";
import { WikiMemory } from "@/components/admin/WikiMemory";
import { DigestSettings } from "@/components/admin/DigestSettings";
import { PersonAvatar } from "@/components/ConversationAvatar";
import { AvatarCropDialog } from "@/components/AvatarCropDialog";
import { FormLabel } from "@/components/FormLabel";
import { IdentityHeader, SettingsCard, SettingsItem, SettingsPage, SettingsSection } from "@/components/settings/parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { api, uploadAvatar, type ProfileInput } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { confirmAction } from "@/lib/confirm";
import { cropAvatar, readImage } from "@/lib/avatar";
import { useOrgName } from "@/lib/org";
import { useOpenParam } from "@/lib/open-param";
import { closeSettings, openSettings, type SettingsTab, useSettingsTab } from "@/lib/settings";
import { defineMessages, useT } from "@/i18n";

// Recharts only loads with the usage and server tabs.
const Usage = lazy(() => import("@/components/Usage").then((m) => ({ default: m.Usage })));
const Server = lazy(() => import("@/components/admin/Server").then((m) => ({ default: m.Server })));

type Group = "account" | "organization" | "instance";

const tabs: { id: SettingsTab; icon: IconComponent; group: Group; admin?: true }[] = [
  { id: "general", icon: SlidersIcon, group: "account" },
  { id: "security", icon: ShieldCheckIcon, group: "account" },
  { id: "availability", icon: CalendarClockIcon, group: "account" },
  { id: "safe", icon: LockIcon, group: "account" },
  { id: "appearance", icon: PaletteIcon, group: "account" },
  { id: "mobile", icon: SmartphoneIcon, group: "account" },
  { id: "usage", icon: ChartIcon, group: "account" },
  { id: "organization", icon: BuildingIcon, group: "organization", admin: true },
  { id: "users", icon: UsersIcon, group: "organization", admin: true },
  { id: "agents", icon: BotIcon, group: "organization", admin: true },
  { id: "access", icon: KeyIcon, group: "organization", admin: true },
  { id: "integrations", icon: PlugIcon, group: "organization", admin: true },
  { id: "models", icon: LayersIcon, group: "organization", admin: true },
  { id: "memory", icon: BrainIcon, group: "organization", admin: true },
  { id: "digest", icon: FileTextIcon, group: "organization", admin: true },
  { id: "status", icon: CheckCircleIcon, group: "instance", admin: true },
  { id: "server", icon: ServerIcon, group: "instance", admin: true },
  { id: "machines", icon: MonitorIcon, group: "instance", admin: true },
  { id: "browser", icon: GlobeIcon, group: "instance", admin: true },
  { id: "updates", icon: RefreshIcon, group: "instance", admin: true },
];

type ProfileField = "firstName" | "lastName" | "username" | "title" | "bio";

const messages = defineMessages({
  en: {
    settings: "Settings",
    tabs: {
      general: "General",
      security: "Security",
      availability: "Availability",
      appearance: "Appearance",
      mobile: "Mobile app",
      organization: "Organization",
      users: "Users",
      agents: "Agents",
      access: "Access",
      safe: "Vault",
      vault: "Technical secrets",
      integrations: "Integrations",
      models: "Models",
      memory: "Memory",
      digest: "Recaps",
      usage: "Usage",
      status: "Status",
      server: "Server",
      machines: "SSH machines",
      browser: "Browser",
      updates: "Updates",
    } as Record<SettingsTab, string>,
    profile: "Profile",
    account: "Account",
    email: "Email",
    orgRole: "Role in the organization",
    signOutHere: "Sign out of this device",
    groups: { account: "Account", organization: "Organization", instance: "Instance" } as Record<Group, string>,
    search: "Search settings",
    backToApp: "Back to app",
    noMatch: "No setting matches.",
    admin: "Admin",
    member: "Member",
    roleIn: (admin: boolean, org: string) => `${admin ? "admin" : "member"} at ${org}`,
    fields: { firstName: "First name", lastName: "Last name", username: "Username", title: "Role", bio: "Bio" } as Record<ProfileField, string>,
    emptyField: { firstName: "Add a first name", lastName: "Add a last name", username: "Choose a username", title: "Add a role", bio: "Add a bio" } as Record<ProfileField, string>,
    placeholders: { firstName: "", lastName: "", username: "first.last", title: "Developer, spouse…", bio: "A few words about you and what you do here." } as Record<ProfileField, string>,
    changePhoto: "Change photo",
    addPhoto: "Add a photo",
    removePhoto: "Remove",
    removePhotoTitle: "Remove your profile photo?",
    removePhotoBody: "Your initials will show instead.",
    unreadable: "This image couldn't be read.",
    availabilityHelp: "Colleagues and bots see when you're away or outside your working hours: they're told before writing to you, and bots avoid calling on you.",
  },
  fr: {
    settings: "Paramètres",
    tabs: {
      general: "Général",
      security: "Sécurité",
      availability: "Disponibilité",
      appearance: "Apparence",
      mobile: "App mobile",
      organization: "Organisation",
      users: "Utilisateurs",
      agents: "Agents",
      access: "Accès",
      safe: "Coffre-fort",
      vault: "Secrets techniques",
      integrations: "Intégrations",
      models: "Modèles",
      memory: "Mémoire",
      digest: "Récaps",
      usage: "Consommation",
      status: "Statut",
      server: "Serveur",
      machines: "Machines SSH",
      browser: "Navigateur",
      updates: "Mises à jour",
    },
    profile: "Profil",
    account: "Compte",
    email: "E-mail",
    orgRole: "Rôle dans l'organisation",
    signOutHere: "Se déconnecter de cet appareil",
    groups: { account: "Compte", organization: "Organisation", instance: "Instance" },
    search: "Rechercher un réglage",
    backToApp: "Retour à l'app",
    noMatch: "Aucun réglage ne correspond.",
    admin: "Admin",
    member: "Membre",
    // « admin d'E-Do Studio », « membre de Acme »: elided before a vowel.
    roleIn: (admin: boolean, org: string) => `${admin ? "admin" : "membre"} ${/^[aeiouyhàâéèêëîïôûü]/i.test(org) ? "d'" : "de "}${org}`,
    fields: { firstName: "Prénom", lastName: "Nom", username: "Nom d'utilisateur", title: "Rôle", bio: "Bio" },
    emptyField: { firstName: "Ajouter un prénom", lastName: "Ajouter un nom", username: "Choisir un nom d'utilisateur", title: "Ajouter un rôle", bio: "Ajouter une bio" },
    placeholders: { firstName: "", lastName: "", username: "prenom.nom", title: "Développeur, conjoint…", bio: "Quelques mots sur toi, ce que tu fais ici." },
    changePhoto: "Changer la photo",
    addPhoto: "Ajouter une photo",
    removePhoto: "Retirer",
    removePhotoTitle: "Retirer ta photo de profil ?",
    removePhotoBody: "Tes initiales s'afficheront à la place.",
    unreadable: "Cette image n'a pas pu être lue.",
    availabilityHelp: "Tes collègues et les bots voient quand tu es absent·e ou hors de tes horaires : ils sont prévenus avant de t'écrire, et les bots évitent de te solliciter.",
  },
});

/** The tabs this account sees: the admin ones only for admins. */
function useVisibleTabs() {
  const { user } = useRouteContext({ from: "/app" });
  return tabs.filter((t) => !t.admin || user.role === "admin");
}

/** The open tab, once checked: the technical secrets live in the Coffre-fort, and a tab this account can't see falls back to General. */
function useOpenTab(): SettingsTab {
  const requested = useSettingsTab() ?? "general";
  const visible = useVisibleTabs();
  const wanted = requested === "vault" ? "safe" : requested;
  return visible.some((t) => t.id === wanted) ? wanted : "general";
}

/**
 * Desktop (Figma « Agora v3 · réglages », Linear's way): the settings take over the sidebar. Its
 * column becomes their navigation; the tab renders in the main panel (SettingsMain). AppShell swaps
 * them in while settings are open.
 */
export function SettingsSidebar() {
  useSetAsideOpen(true);
  // Escape leaves the settings, unless a dialog, menu or list above them takes it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return;
      closeSettings();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <Sidebar collapsible="none" className="w-60 shrink-0">
      <SettingsNav />
    </Sidebar>
  );
}

/**
 * `?open=` belongs to the page under the settings while they show their own lists' selection in it:
 * set aside when they open, put back when they close.
 */
function useSetAsideOpen(active: boolean) {
  const [open, setOpen] = useOpenParam();
  const aside = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!active) return;
    aside.current = open;
    if (open) setOpen(undefined);
    return () => setOpen(aside.current);
    // Only on opening and closing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
}

/** The open tab, in AppShell's main panel. */
export function SettingsMain() {
  const tab = useOpenTab();
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <SettingsContent key={tab} tab={tab} />
    </div>
  );
}

/**
 * Phone, and the simple interface (no sidebar to take over): the settings as a full-screen page,
 * their navigation on top on a phone, on the left otherwise. Opened via openSettings().
 */
export function Settings() {
  const requested = useSettingsTab();
  const open = useOpenTab();
  const t = useT(messages);
  const c = useT(common);
  useSetAsideOpen(requested !== null);
  // The tab stays on screen during the close animation.
  const [tab, setTab] = useState(open);
  if (requested !== null && open !== tab) setTab(open);

  return (
    <Dialog open={requested !== null} onOpenChange={(open) => !open && closeSettings()}>
      <DialogContent
        showCloseButton={false}
        // Opened with the mouse, nothing is focused: no ring around the search before you type.
        initialFocus={(type) => type === "keyboard"}
        className="flex h-dvh flex-col gap-0 overflow-hidden p-0 sm:top-0 sm:left-0 sm:h-dvh sm:max-h-none sm:w-full sm:max-w-none sm:translate-x-0 sm:translate-y-0 sm:flex-row sm:rounded-none sm:bg-sidebar sm:ring-0"
      >
        <DialogTitle className="sr-only">{t.settings}</DialogTitle>
        <Sidebar collapsible="none" className="max-h-60 w-full shrink-0 border-b pr-10 sm:max-h-none sm:w-60 sm:border-b-0 sm:pr-0">
          <SettingsNav />
        </Sidebar>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background sm:my-2 sm:mr-2 sm:overflow-hidden sm:rounded-lg sm:border">
          <SettingsContent key={tab} tab={tab} />
        </div>
        <DialogClose render={<Button variant="ghost" size="icon-sm" className="absolute top-3 right-3 sm:hidden" />}>
          <CloseIcon />
          <span className="sr-only">{c.close}</span>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

/** « Retour à l'app », the search, then the tabs in their groups: the app sidebar's rows. */
function SettingsNav() {
  const m = useT(messages);
  const visible = useVisibleTabs();
  const tab = useOpenTab();
  const [, setOpen] = useOpenParam();
  const [q, setQ] = useState("");
  const query = q.trim().toLowerCase();
  const shown = visible.filter((x) => m.tabs[x.id].toLowerCase().includes(query));
  const row = "h-7.5 gap-2.5 text-ui data-active:font-normal";
  return (
    <>
      <SidebarHeader className="gap-px px-3 pt-3.5 pb-0 desktop-app:pt-2.75">
        {/* Only the first row makes room for the traffic lights; the search under it keeps the full width. */}
        <SidebarMenu className="gap-px desktop-app:pl-19">
          <SidebarMenuItem>
            <SidebarMenuButton className={row} onClick={closeSettings}>
              <ArrowLeftIcon />
              <span>{m.backToApp}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <InputGroup className="mt-2">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              // Escape clears the search first, then leaves the settings.
              if (e.key === "Escape" && q) {
                e.preventDefault();
                setQ("");
              }
            }}
            placeholder={m.search}
            aria-label={m.search}
          />
        </InputGroup>
      </SidebarHeader>
      <SidebarContent role="navigation" aria-label={m.settings} className="gap-0 px-1 pb-3">
        {!shown.length && <p className="px-3 py-4 text-ui text-muted-foreground">{m.noMatch}</p>}
        {(["account", "organization", "instance"] as Group[]).map((group) => {
          const items = shown.filter((x) => x.group === group);
          if (!items.length) return null;
          return (
            <SidebarGroup key={group} className="pt-3.5">
              <SidebarGroupLabel className="h-auto pb-1 leading-4.25 font-normal text-muted-foreground">{m.groups[group]}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu className="gap-px">
                  {items.map((x) => (
                    <SidebarMenuItem key={x.id}>
                      <SidebarMenuButton isActive={tab === x.id} aria-current={tab === x.id ? "page" : undefined} className={row}
                        onClick={() => {
                          // A new tab starts with nothing open in its list.
                          if (x.id !== tab) setOpen(undefined);
                          openSettings(x.id);
                        }}
                      >
                        <x.icon />
                        <span className="truncate">{m.tabs[x.id]}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          );
        })}
      </SidebarContent>
    </>
  );
}

/**
 * The open tab. List pages (users, agents, integrations, machines, vault) and the memory graph fill the panel; every other tab is
 * a centred column of cards (SettingsPage).
 */
function SettingsContent({ tab }: { tab: SettingsTab }) {
  const { user } = useRouteContext({ from: "/app" });
  const isAdmin = user.role === "admin";
  const t = useT(messages);
  let page: ReactNode;
  if (tab === "memory" || tab === "users" || tab === "agents" || tab === "integrations" || tab === "machines" || tab === "safe")
    return (
      <RestartProvider>
        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
          {tab === "memory" && <WikiMemory />}
          {tab === "users" && <Users />}
          {tab === "agents" && <Agents />}
          {tab === "integrations" && <AppIntegrations />}
          {tab === "machines" && <Machines />}
          {/* Everything secret in one place: yours, then (admins) the organization's technical secrets. */}
          {tab === "safe" && <Safe />}
        </div>
      </RestartProvider>
    );
  switch (tab) {
    case "general":
      page = <General />;
      break;
    case "security":
      page = (
        <>
          <SectionHeader title={t.tabs.security} />
          <TwoFactor />
          {isAdmin && (
            <>
              <RequireTwoFactor />
              <NewBotsAllTools />
            </>
          )}
        </>
      );
      break;
    case "availability":
      page = (
        <>
          <SectionHeader title={t.tabs.availability} text={t.availabilityHelp} />
          <AvailabilityEditor userId={user.id} self />
        </>
      );
      break;
    case "appearance":
      page = <Appearance />;
      break;
    case "mobile":
      page = (
        <>
          <SectionHeader title={t.tabs.mobile} />
          <MobileApp />
          <IMessageLink />
        </>
      );
      break;
    case "organization":
      page = (
        <>
          <SectionHeader title={t.tabs.organization} />
          <OrgSettings />
        </>
      );
      break;
    case "access":
      page = <Access />;
      break;
    case "models":
      page = <Models />;
      break;
    case "usage":
      page = (
        <Suspense fallback={<Loading />}>
          <Usage />
        </Suspense>
      );
      break;
    case "status":
      page = <Status />;
      break;
    case "server":
      page = (
        <Suspense fallback={<Loading />}>
          <Server />
        </Suspense>
      );
      break;
    case "updates":
      page = <Updates />;
      break;
    case "digest":
      page = <DigestSettings />;
      break;
    case "browser":
      page = <BrowserSettings />;
      break;
  }
  return (
    <SettingsPage wide={tab === "usage"}>
      <RestartProvider>{page}</RestartProvider>
    </SettingsPage>
  );
}

/* ---------- Général ---------- */

/** Figma 774:941: who you are (the photo, the name, the role), then the profile and the account, one row per field. */
function General() {
  const { user } = useRouteContext({ from: "/app" });
  const navigate = useNavigate();
  const t = useT(messages);
  const ts = useT(simple);
  const isAdmin = user.role === "admin";
  // One field edited at a time, in its row.
  const [editing, setEditing] = useState<ProfileField | null>(null);
  const fields: ProfileField[] = ["firstName", "lastName", "username", "title", "bio"];

  return (
    <>
      <Identity />
      <SettingsSection title={t.profile}>
        <SettingsCard>
          {fields.map((f) => (
            <ProfileRow key={f} field={f} editing={editing === f} onEdit={() => setEditing(f)} onDone={() => setEditing(null)} />
          ))}
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t.account}>
        <SettingsCard>
          <SettingsItem label={t.email} value={user.email} />
          <SettingsItem label={t.orgRole} value={isAdmin ? t.admin : t.member} />
          {/* Admins pick their own interface in Appearance; members get the one an admin set. */}
          <SettingsItem label={ts.interface} value={ts.uiMode[isSimple(user) ? "simple" : "full"]} onClick={isAdmin ? () => openSettings("appearance") : undefined} />
          <SettingsItem
            label={t.signOutHere}
            tone="destructive"
            onClick={async () => {
              await authClient.signOut();
              closeSettings();
              navigate({ to: "/login" });
            }}
          />
        </SettingsCard>
      </SettingsSection>
    </>
  );
}

/** The page's head: the photo (changed right away, through the crop dialog), the name, the role in the organization. */
function Identity() {
  const { user } = useRouteContext({ from: "/app" });
  const router = useRouter();
  const qc = useQueryClient();
  const t = useT(messages);
  const org = useOrgName();
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ bitmap: ImageBitmap; url: string } | null>(null);
  const refresh = async () => {
    // The session (route context) carries the profile: refetch it.
    await router.invalidate();
    qc.invalidateQueries({ queryKey: ["users"] });
    qc.invalidateQueries({ queryKey: ["conversations"] });
  };
  const upload = useMutation({ mutationFn: (photo: Blob) => uploadAvatar(photo), onSuccess: refresh });
  const remove = useMutation({ mutationFn: () => api("/me/avatar", { method: "DELETE" }), onSuccess: refresh });
  const close = () => {
    if (!picked) return;
    picked.bitmap.close();
    URL.revokeObjectURL(picked.url);
    setPicked(null);
  };
  const busy = upload.isPending || remove.isPending;

  return (
    <>
      <IdentityHeader
        media={<PersonAvatar person={{ id: user.id, name: user.name, image: user.image ?? null }} className="size-14" />}
        name={user.name}
        line={[user.title, t.roleIn(user.role === "admin", org)].filter(Boolean).join(", ")}
        action={
          <>
            {user.image && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                className="text-muted-foreground"
                onClick={async () => (await confirmAction({ title: t.removePhotoTitle, description: t.removePhotoBody, action: t.removePhoto })) && remove.mutate()}
              >
                {t.removePhoto}
              </Button>
            )}
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
              {user.image ? t.changePhoto : t.addPhoto}
            </Button>
          </>
        }
      />
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          try {
            setPicked({ bitmap: await readImage(file), url: URL.createObjectURL(file) });
          } catch {
            toast.error(t.unreadable);
          }
        }}
      />
      <AvatarCropDialog
        image={picked}
        onCancel={close}
        onApply={async (crop) => {
          if (!picked) return;
          try {
            upload.mutate(await cropAvatar(picked.bitmap, crop));
          } catch {
            toast.error(t.unreadable);
          }
          close();
        }}
      />
    </>
  );
}

/** A profile field: its value in the row, edited in place (the whole profile is saved, as PATCH /me expects). */
function ProfileRow({ field, editing, onEdit, onDone }: { field: ProfileField; editing: boolean; onEdit: () => void; onDone: () => void }) {
  const { user } = useRouteContext({ from: "/app" });
  const router = useRouter();
  const qc = useQueryClient();
  const t = useT(messages);
  const c = useT(common);
  const current: ProfileInput = { firstName: user.firstName ?? "", lastName: user.lastName ?? "", title: user.title ?? "", username: user.username ?? "", bio: user.bio ?? "" };
  const value = current[field] ?? "";
  const save = useMutation({
    mutationFn: (profile: ProfileInput) => api("/me", { method: "PATCH", body: JSON.stringify(profile) }),
    onSuccess: async () => {
      onDone();
      await router.invalidate();
      qc.invalidateQueries({ queryKey: ["users"] });
      qc.invalidateQueries({ queryKey: ["conversations"] });
    },
  });

  if (!editing) return <SettingsItem label={t.fields[field]} value={value || t.emptyField[field]} onClick={onEdit} />;

  const id = `profile-${field}`;
  const required = field !== "bio";
  const props = { id, name: field, defaultValue: value, required, autoFocus: true, placeholder: t.placeholders[field] || undefined };
  return (
    <form
      className="flex items-start gap-3 px-4 py-2"
      onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), onDone())}
      onSubmit={(e) => {
        e.preventDefault();
        const next = String(new FormData(e.currentTarget).get(field) ?? "").trim();
        if (next === value) return onDone();
        save.mutate({ ...current, [field]: next });
      }}
    >
      <FormLabel htmlFor={id} required={required} className="min-h-8 w-36 shrink-0 text-foreground">
        {t.fields[field]}
      </FormLabel>
      <div className="min-w-0 flex-1">
        {field === "bio" ? (
          <Textarea {...props} maxLength={500} rows={3} />
        ) : field === "username" ? (
          <Input {...props} maxLength={30} pattern="[a-zA-Z0-9._]{2,30}" autoComplete="username" autoCapitalize="none" spellCheck={false} />
        ) : (
          <Input {...props} maxLength={60} autoComplete={field === "firstName" ? "given-name" : field === "lastName" ? "family-name" : undefined} />
        )}
      </div>
      <Button type="button" variant="ghost" size="sm" className="mt-0.5" onClick={onDone}>
        {c.cancel}
      </Button>
      <Button type="submit" size="sm" className="mt-0.5" disabled={save.isPending}>
        {save.isPending ? c.saving : c.save}
      </Button>
    </form>
  );
}
