import { confirmAction } from "@/lib/confirm";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { ComposeIcon, GridIcon, MailIcon, PlusIcon, ShieldCheckIcon, UserIcon } from "@/components/icons";
import { isSimple, UI_MODES, type UiMode } from "@agora/core";
import { common, simple } from "@agora/core/i18n";
import { AvailabilityEditor } from "@/components/AvailabilityEditor";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { IMessageQr, smsUrl } from "@/components/IMessageLink";
import { authClient } from "@/lib/auth";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PersonAvatar } from "@/components/ConversationAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { PaneBody, PaneGroup, PaneHeader, paneRow, RowText, TwoPane } from "@/components/TwoPane";
import { IdentityHeader, PageTitle, SettingsCard, SettingsItem, SettingsPage, SettingsSection, useSettingsSelection } from "@/components/settings/parts";
import { api, type AdminInvitation, type AdminUser, type InvitationSent } from "@/lib/api";
import { adminInvitationsQuery, adminUsersQuery } from "@/lib/queries";
import { defineMessages, intlLocale, useLocale, useT } from "@/i18n";
import { ErrorText, LoadError, Loading } from "./ui";
import { cn } from "@/lib/utils";

const messages = defineMessages({
  en: {
    title: "Users",
    editRole: "Edit displayed role",
    saveRole: "Save",
    text: "Invite someone by email: they create their profile from the link they receive. You can then change their role and access.",
    email: "Email",
    emailPlaceholder: "firstname@example.com",
    username: "Username",
    sending: "Sending…",
    invite: "Invite",
    inviteLegend: "Invite someone",
    noMembers: "No members yet.",
    pending: "Pending",
    member: "Member",
    admin: "Admin",
    access: "Access",
    profile: "Profile",
    orgRole: "Role in the organization",
    shownRole: "Displayed role",
    availability: "Availability",
    memberSince: (date: string) => `member since ${date}`,
    twoFactor: "Two-factor authentication",
    on: "On",
    off: "Off",
    roleOf: (name: string) => `${name}'s role`,
    scheduleOf: (name: string) => `${name}'s availability`,
    scheduleHelp: "Working hours, absences and do not disturb, seen by colleagues and bots.",
    roleTitle: "Role shown on the profile",
    addRole: "Add a role",
    ownAccess: "You can't change your own access.",
    expired: "Link expired",
    invitedOn: (date: string) => `Invited on ${date}`,
    invitation: "Invitation",
    status: "Status",
    resend: "Resend the invitation",
    revoke: "Cancel the invitation",
    revokeTitle: (email: string) => `Cancel the invitation for ${email}?`,
    revokeBody: "The link sent by email will stop working. You can invite them again later.",
    sentTo: (email: string) => `Invitation sent to ${email}.`,
    mailOff: "Sending emails isn't set up.",
    passLink: (email: string) => `Send this link to ${email}:`,
    copied: "Copied",
    copy: "Copy",
    remove: "Remove from the organization",
    removeAction: "Delete",
    impersonate: (name: string) => `Sign in as ${name}`,
    imessage: "iMessage",
    imessageNumber: "Linked number",
    imessageNone: "Not linked",
    imessageShare: "Share the link",
    imessageShareTitle: (name: string) => `Link ${name}'s iPhone`,
    imessageShareHelp: (name: string) =>
      `Send ${name} this link, or have them scan the code with their iPhone's camera: Messages opens with the message ready. It works for 7 days, and a new link replaces this one.`,
    imessageCode: (address: string) => `Or they send this code to ${address}:`,
    imessageMail: "Send by email",
    imessageMailed: (email: string) => `Link sent to ${email}.`,
    imessageCodeFailed: "Couldn't create a code.",
    removeTitle: (name: string) => `Delete ${name}'s account?`,
    removeBody:
      "They are signed out everywhere and lose access to the app. Their messages, tasks and conversations stay, without their name. This can't be undone, but you can invite them again.",
  },
  fr: {
    title: "Utilisateurs",
    text: "Invite quelqu'un par email : il crée son profil depuis le lien reçu. Tu peux ensuite changer son rôle et son accès.",
    email: "E-mail",
    emailPlaceholder: "prenom@exemple.com",
    username: "Nom d'utilisateur",
    sending: "Envoi…",
    invite: "Inviter",
    inviteLegend: "Inviter quelqu'un",
    noMembers: "Aucun membre pour l'instant.",
    pending: "En attente",
    member: "Membre",
    admin: "Admin",
    access: "Accès",
    profile: "Profil",
    orgRole: "Rôle dans l'organisation",
    shownRole: "Rôle affiché",
    availability: "Disponibilité",
    memberSince: (date: string) => `membre depuis le ${date}`,
    twoFactor: "Double authentification",
    on: "Activée",
    off: "Désactivée",
    roleOf: (name: string) => `Rôle de ${name}`,
    scheduleOf: (name: string) => `Disponibilité de ${name}`,
    scheduleHelp: "Horaires, absences et ne pas déranger, visibles par les collègues et les bots.",
    roleTitle: "Rôle affiché sur le profil",
    editRole: "Modifier le rôle affiché",
    saveRole: "Enregistrer",
    addRole: "Ajouter un rôle",
    ownAccess: "Tu ne peux pas modifier ton propre accès.",
    expired: "Lien expiré",
    invitedOn: (date: string) => `Invité le ${date}`,
    invitation: "Invitation",
    status: "État",
    resend: "Renvoyer l'invitation",
    revoke: "Annuler l'invitation",
    revokeTitle: (email: string) => `Annuler l'invitation de ${email} ?`,
    revokeBody: "Le lien envoyé par email ne fonctionnera plus. Tu pourras l'inviter à nouveau.",
    sentTo: (email: string) => `Invitation envoyée à ${email}.`,
    mailOff: "L'envoi d'emails n'est pas configuré.",
    passLink: (email: string) => `Transmets ce lien à ${email} :`,
    copied: "Copié",
    copy: "Copier",
    remove: "Retirer de l'organisation",
    removeAction: "Supprimer",
    impersonate: (name: string) => `Se connecter en tant que ${name}`,
    imessage: "iMessage",
    imessageNumber: "Numéro lié",
    imessageNone: "Non lié",
    imessageShare: "Partager le lien",
    imessageShareTitle: (name: string) => `Lier l'iPhone de ${name}`,
    imessageShareHelp: (name: string) =>
      `Envoie ce lien à ${name}, ou fais-lui scanner le code avec l'appareil photo de son iPhone : Messages s'ouvre avec le message prêt. Il fonctionne 7 jours, et un nouveau lien remplace celui-ci.`,
    imessageCode: (address: string) => `Ou envoyer ce code à ${address} :`,
    imessageMail: "Envoyer par e-mail",
    imessageMailed: (email: string) => `Lien envoyé à ${email}.`,
    imessageCodeFailed: "Impossible de créer un code.",
    removeTitle: (name: string) => `Supprimer le compte de ${name} ?`,
    removeBody:
      "Ses sessions sont fermées partout et l'app ne lui est plus accessible. Ses messages, tâches et conversations restent, sans son nom. C'est définitif, mais tu pourras l'inviter à nouveau.",
  },
});

type InviteBody = { email: string; role: string; uiMode: string };
/** What `?open=` holds on this page: a member's id, `inv:<id>` for an invitation, `new` to invite. */
const INVITE = "new";
const invitationKey = (id: string) => `inv:${id}`;

/**
 * Figma 774:1441: the members on the left (pending invitations under them, « + » to invite), the
 * selected one on the right, its access and profile in cards.
 */
export function Users() {
  const t = useT(messages);
  const c = useT(common);
  const me = useRouteContext({ from: "/app" }).user.id;
  const { data: users, isPending, error } = useQuery(adminUsersQuery);
  const { data: invitations = [] } = useQuery(adminInvitationsQuery);
  const { open, selected, select } = useSettingsSelection(users?.[0]?.id);
  /** Result of the last send, shown until the next invitation. */
  const [result, setResult] = useState<(InvitationSent & { email: string }) | null>(null);

  const user = users?.find((u) => u.id === selected);
  const invitation = invitations.find((i) => invitationKey(i.id) === selected);

  const list = (
    <>
      <PaneHeader
        title={t.title}
        count={users?.length}
        action={
          <Button variant="secondary" size="icon-sm" aria-label={t.inviteLegend} title={t.inviteLegend} aria-pressed={selected === INVITE} onClick={() => select(INVITE)}>
            <PlusIcon />
          </Button>
        }
      />
      <PaneBody>
        {isPending ? (
          <Loading />
        ) : !users ? (
          <LoadError error={error} />
        ) : !users.length ? (
          <p className="px-2 text-ui text-muted-foreground">{t.noMembers}</p>
        ) : (
          <div role="list" className="flex flex-col gap-px">
            {users.map((u) => (
              <button key={u.id} type="button" role="listitem" aria-current={selected === u.id || undefined} className={paneRow(selected === u.id)} onClick={() => select(u.id)}>
                <PersonAvatar person={u} className="size-6" />
                <RowText title={u.name} preview={u.title || undefined} />
                {(u.id === me || u.role === "admin") && <span className="shrink-0 text-xs text-muted-foreground">{u.id === me ? c.you : t.admin}</span>}
              </button>
            ))}
          </div>
        )}
        {invitations.length > 0 && (
          <PaneGroup label={t.pending} count={invitations.length}>
            {invitations.map((inv) => (
              <button
                key={inv.id}
                type="button"
                aria-current={selected === invitationKey(inv.id) || undefined}
                className={paneRow(selected === invitationKey(inv.id))}
                onClick={() => select(invitationKey(inv.id))}
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-3.5">
                  <MailIcon />
                </span>
                <RowText title={inv.email} preview={<InvitationState invitation={inv} />} />
              </button>
            ))}
          </PaneGroup>
        )}
      </PaneBody>
    </>
  );

  // A member or invitation that went away (deleted, accepted) leaves the pane empty.
  const detail =
    selected === INVITE ? (
      <InviteForm result={result} onResult={setResult} />
    ) : user ? (
      <UserDetail key={user.id} user={user} onRemoved={() => select(undefined)} />
    ) : invitation ? (
      <InvitationDetail
        key={invitation.id}
        invitation={invitation}
        result={result?.email === invitation.email ? result : null}
        onSent={(sent) => setResult({ ...sent, email: invitation.email })}
        onRevoked={() => select(undefined)}
      />
    ) : null;

  return (
    <TwoPane list={list} detailOpen={!!open} onBack={() => select(undefined)}>
      {detail}
    </TwoPane>
  );
}

/** The right pane when inviting: the address, their access and interface, send; the link to pass on if no email went out. */
function InviteForm({ result, onResult }: { result: (InvitationSent & { email: string }) | null; onResult: (r: (InvitationSent & { email: string }) | null) => void }) {
  const t = useT(messages);
  const qc = useQueryClient();
  const invite = useMutation({
    mutationFn: (body: InviteBody) => api<InvitationSent>("/admin/invitations", { method: "POST", body: JSON.stringify(body) }),
    onMutate: () => onResult(null),
    onSuccess: (sent, body) => {
      onResult({ ...sent, email: body.email });
      qc.invalidateQueries({ queryKey: adminInvitationsQuery.queryKey });
    },
    // The form stays open: the toast is the only sign it went out.
    meta: { loading: t.sending, success: (sent: InvitationSent, body: InviteBody) => (sent.sent ? t.sentTo(body.email) : undefined), error: false },
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    invite.mutate(
      // Admins always get the full interface.
      { email: String(f.get("email") ?? "").trim(), role: String(f.get("role")), uiMode: f.get("role") === "admin" ? "full" : String(f.get("uiMode")) },
      { onSuccess: () => form.reset() },
    );
  };

  return (
    <SettingsPage>
      <PageTitle title={t.inviteLegend} text={t.text} />
      <Card>
        <CardContent className="flex flex-col gap-3">
          {/* A single row: address, access, send. The invitee fills in the rest of the profile. */}
          <form onSubmit={submit} className="flex items-center gap-2">
            <Input name="email" type="email" required aria-label={t.email} placeholder={t.emailPlaceholder} autoComplete="off" autoFocus />
            <AccessSelect name="role" defaultValue="user" className="w-32 shrink-0" />
            <UiModeSelect name="uiMode" defaultValue="full" className="w-32 shrink-0" />
            <Button type="submit" disabled={invite.isPending}>
              {invite.isPending ? t.sending : t.invite}
            </Button>
          </form>
          <ErrorText error={invite.error} />
          {result && <SentNotice result={result} email={result.email} />}
        </CardContent>
      </Card>
    </SettingsPage>
  );
}

/** App access (admin/member); not to be confused with the profile's free-text role. */
function AccessSelect({
  className,
  value,
  defaultValue,
  onValueChange,
  name,
  disabled,
  title,
}: {
  className?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  name?: string;
  disabled?: boolean;
  title?: string;
}) {
  const t = useT(messages);
  const access = [
    { value: "user", label: t.member, icon: <UserIcon /> },
    { value: "admin", label: t.admin, icon: <ShieldCheckIcon /> },
  ];
  return (
    <Select
      items={access}
      value={value}
      defaultValue={defaultValue}
      name={name}
      disabled={disabled}
      onValueChange={(v) => v != null && onValueChange?.(v as string)}
    >
      <SelectTrigger aria-label={t.access} title={title} className={className}>
        <SelectValue>
          {(v: string | null) => {
            const a = access.find((x) => x.value === v);
            return a ? (
              <>
                {a.icon}
                {a.label}
              </>
            ) : null;
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="end">
        {access.map((a) => (
          <SelectItem key={a.value} value={a.value}>
            {a.icon}
            {a.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The interface they get (@agora/core isSimple): simple (one chat and its history) or full. */
function UiModeSelect({ className, defaultValue, name }: { className?: string; defaultValue?: UiMode; name?: string }) {
  const t = useT(simple);
  const modes = UI_MODES.map((value) => ({ value, label: t.uiMode[value], icon: modeIcon[value] }));
  return (
    <Select items={modes} defaultValue={defaultValue} name={name}>
      <SelectTrigger aria-label={t.interface} className={className}>
        <SelectValue>
          {(v: string | null) => {
            const m = modes.find((x) => x.value === v);
            return m ? (
              <>
                {m.icon}
                {m.label}
              </>
            ) : null;
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="end" className="w-72">
        {modes.map((m) => (
          <SelectItem key={m.value} value={m.value}>
            {m.icon}
            <span className="flex flex-col">
              {m.label}
              <span className="text-xs text-muted-foreground">{t.uiModeHint[m.value]}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const modeIcon: Record<UiMode, React.ReactNode> = { simple: <ComposeIcon />, full: <GridIcon /> };

/** A member: who they are, their access (role, interface), their profile, and removing them. */
function UserDetail({ user: u, onRemoved }: { user: AdminUser; onRemoved: () => void }) {
  const t = useT(messages);
  const ts = useT(simple);
  const qc = useQueryClient();
  const me = useRouteContext({ from: "/app" }).user.id;
  const [title, setTitle] = useState(u.title);
  const [scheduling, setScheduling] = useState(false);
  const [editing, setEditing] = useState(false);
  const update = useMutation({
    mutationFn: (patch: { role?: string; title?: string; uiMode?: UiMode }) =>
      api(`/admin/users/${encodeURIComponent(u.id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
    onSettled: () => qc.invalidateQueries({ queryKey: adminUsersQuery.queryKey }),
    onError: () => setTitle(u.title),
  });
  const remove = useMutation({
    mutationFn: () => api(`/admin/users/${encodeURIComponent(u.id)}`, { method: "DELETE" }),
    onSuccess: () => {
      onRemoved();
      qc.invalidateQueries({ queryKey: adminUsersQuery.queryKey });
    },
  });
  const impersonate = useMutation({
    mutationFn: async () => {
      const { error } = await authClient.admin.impersonateUser({ userId: u.id });
      if (error) throw new Error(error.message);
    },
    // A fresh page: nothing of the admin's (queries, events stream) carries over.
    onSuccess: () => window.location.assign("/"),
  });
  const [sharing, setSharing] = useState(false);
  const imessage = useQuery({
    queryKey: ["admin", "imessage", u.id],
    queryFn: () => api<IMessageState>(`/admin/users/${encodeURIComponent(u.id)}/imessage`),
    // While the link is shown, watch for the message that links their number.
    refetchInterval: sharing ? 3000 : false,
  });
  const saveTitle = () => {
    const next = title.trim();
    if (!next) return setTitle(u.title);
    if (next !== u.title) update.mutate({ title: next });
  };

  const locale = intlLocale(useLocale());
  const isMe = u.id === me;
  const access = u.role === "admin" ? "admin" : "user";
  const busy = remove.isPending || update.isPending;
  const since = t.memberSince(new Date(u.createdAt).toLocaleDateString(locale, { day: "numeric", month: "long", year: new Date(u.createdAt).getFullYear() === new Date().getFullYear() ? undefined : "numeric" }));
  return (
    <SettingsPage>
      <IdentityHeader media={<PersonAvatar person={u} className="size-14" />} name={u.name} line={u.title ? `${u.title}, ${since}` : since.charAt(0).toUpperCase() + since.slice(1)} />

      <SettingsSection title={t.access}>
        <SettingsCard>
          <DropdownMenu>
            <DropdownMenuTrigger render={<SettingsItem interactive label={t.orgRole} value={access === "admin" ? t.admin : t.member} disabled={busy} />} />
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{isMe ? t.ownAccess : t.orgRole}</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={access} onValueChange={(role) => role !== access && update.mutate({ role: role as string })}>
                  <DropdownMenuRadioItem value="user" disabled={isMe}>
                    <UserIcon />
                    {t.member}
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="admin" disabled={isMe}>
                    <ShieldCheckIcon />
                    {t.admin}
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger render={<SettingsItem interactive label={ts.interface} value={ts.uiMode[isSimple(u) ? "simple" : "full"]} disabled={busy} />} />
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{access === "admin" ? ts.adminsFull : ts.interface}</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={u.uiMode} onValueChange={(mode) => mode !== u.uiMode && update.mutate({ uiMode: mode as UiMode })}>
                  {UI_MODES.map((mode) => (
                    <DropdownMenuRadioItem key={mode} value={mode} disabled={access === "admin"}>
                      {modeIcon[mode]}
                      {ts.uiMode[mode]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <SettingsItem label={t.twoFactor} value={u.twoFactorEnabled ? t.on : t.off} valueTone={u.twoFactorEnabled ? "success" : undefined} />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t.profile}>
        <SettingsCard>
          <SettingsItem label={t.shownRole} value={u.title || t.addRole} title={t.editRole} disabled={busy} onClick={() => setEditing(true)} />
          <SettingsItem label={t.email} value={u.email} />
          {u.username && <SettingsItem label={t.username} value={`@${u.username}`} />}
          <SettingsItem label={t.availability} title={t.scheduleOf(u.name)} onClick={() => setScheduling(true)} />
        </SettingsCard>
      </SettingsSection>

      {imessage.data?.available && (
        <SettingsSection title={t.imessage}>
          <SettingsCard>
            <SettingsItem label={t.imessageNumber} value={imessage.data.linked?.handle ?? t.imessageNone} valueTone={imessage.data.linked ? "success" : undefined} />
            <SettingsItem label={t.imessageShare} onClick={() => setSharing(true)} />
          </SettingsCard>
        </SettingsSection>
      )}

      {/* Better Auth doesn't let an admin be impersonated. */}
      {!isMe && access !== "admin" && (
        <SettingsCard>
          <SettingsItem label={t.impersonate(u.name)} disabled={impersonate.isPending} onClick={() => impersonate.mutate()} chevron={false} />
        </SettingsCard>
      )}

      {!isMe && (
        <SettingsCard>
          <SettingsItem
            label={t.remove}
            tone="destructive"
            disabled={busy}
            onClick={async () => (await confirmAction({ title: t.removeTitle(u.name), description: t.removeBody, action: t.removeAction })) && remove.mutate()}
          />
        </SettingsCard>
      )}

      <Dialog open={editing} onOpenChange={(o) => (setEditing(o), o || setTitle(u.title))}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t.roleOf(u.name)}</DialogTitle>
            <DialogDescription>{t.roleTitle}</DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              saveTitle();
              setEditing(false);
            }}
          >
            <Input aria-label={t.roleOf(u.name)} value={title} maxLength={60} placeholder={t.addRole} onChange={(e) => setTitle(e.target.value)} autoFocus />
            <DialogFooter>
              <Button type="submit">{t.saveRole}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {imessage.data?.available && (
        <ShareIMessageDialog user={u} open={sharing} linkedAt={imessage.data.linked?.linkedAt ?? null} onClose={() => setSharing(false)} />
      )}
      <Dialog open={scheduling} onOpenChange={setScheduling}>
        <DialogContent className="max-h-5/6 overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t.scheduleOf(u.name)}</DialogTitle>
            <DialogDescription>{t.scheduleHelp}</DialogDescription>
          </DialogHeader>
          {scheduling && <AvailabilityEditor userId={u.id} self={isMe} />}
        </DialogContent>
      </Dialog>
    </SettingsPage>
  );
}

type IMessageState = { available: false } | { available: true; address: string; linked: { handle: string; linkedAt: string } | null };
type SharedCode = { code: string; address: string; expiresAt: string; link: string };

/**
 * A link for a colleague to tie their iPhone to iMessage (API admin.ts): the QR code to scan on the
 * spot, the page to paste in a chat, or an email with it. Closes once their number is linked.
 */
function ShareIMessageDialog({ user: u, open, linkedAt, onClose }: { user: AdminUser; open: boolean; linkedAt: string | null; onClose: () => void }) {
  const t = useT(messages);
  const c = useT(common);
  // The number linked (or moved) since the dialog opened: the message arrived.
  const linkedBefore = useRef(linkedAt);
  useEffect(() => {
    if (!open) linkedBefore.current = linkedAt;
    else if (linkedAt && linkedAt !== linkedBefore.current) onClose();
  }, [open, linkedAt, onClose]);
  const code = useQuery({
    queryKey: ["admin", "imessage", u.id, "code"],
    queryFn: () => api<SharedCode>(`/admin/users/${encodeURIComponent(u.id)}/imessage/code`, { method: "POST" }),
    enabled: open,
    gcTime: 0,
    staleTime: Infinity,
  });
  const mail = useMutation({
    mutationFn: (code: string) => api<{ sent: boolean }>(`/admin/users/${encodeURIComponent(u.id)}/imessage/mail`, { method: "POST", body: JSON.stringify({ code }) }),
    meta: { loading: t.sending, success: (r: { sent: boolean }) => (r.sent ? t.imessageMailed(u.email) : undefined), error: false },
  });
  const [copied, setCopied] = useState(false);
  const data = code.data;

  return (
    <Dialog open={open} onOpenChange={(o) => (o || (onClose(), setCopied(false), mail.reset()))}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t.imessageShareTitle(u.name)}</DialogTitle>
          <DialogDescription>{t.imessageShareHelp(u.name)}</DialogDescription>
        </DialogHeader>
        <IMessageQr url={data ? smsUrl(data.address, data.code) : null} placeholder={code.isError ? t.imessageCodeFailed : c.loading} />
        {data && (
          <>
            <div className="flex flex-col items-center gap-1 text-center">
              <p className="text-sm text-muted-foreground">{t.imessageCode(data.address)}</p>
              <p className="font-mono text-2xl font-semibold tracking-widest select-all">{data.code}</p>
            </div>
            <Field orientation="horizontal">
              <Input readOnly aria-label={t.imessageShare} value={data.link} onFocus={(e) => e.currentTarget.select()} />
              <Button
                variant="outline"
                onClick={async () => {
                  await navigator.clipboard.writeText(data.link);
                  setCopied(true);
                }}
              >
                {copied ? t.copied : t.copy}
              </Button>
            </Field>
            {mail.data && !mail.data.sent && <ErrorText error={new Error(t.mailOff)} />}
            <ErrorText error={mail.error} />
          </>
        )}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>{c.close}</DialogClose>
          <Button disabled={!data || mail.isPending} onClick={() => data && mail.mutate(data.code)}>
            {mail.isPending ? t.sending : t.imessageMail}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Where an invitation stands: its access and when it went out, or its link expired (in red). */
function InvitationState({ invitation: inv }: { invitation: AdminInvitation }) {
  const t = useT(messages);
  const locale = intlLocale(useLocale());
  const expired = new Date(inv.expiresAt) < new Date();
  return (
    <span className={cn(expired && "text-destructive")}>
      {expired ? t.expired : t.invitedOn(new Date(inv.createdAt).toLocaleDateString(locale, { day: "numeric", month: "long" }))}
    </span>
  );
}

/** A pending invitation: its access and state, resend it or cancel it. */
function InvitationDetail({
  invitation: inv,
  result,
  onSent,
  onRevoked,
}: {
  invitation: AdminInvitation;
  result: InvitationSent | null;
  onSent: (sent: InvitationSent) => void;
  onRevoked: () => void;
}) {
  const t = useT(messages);
  const ts = useT(simple);
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: adminInvitationsQuery.queryKey });
  const resend = useMutation({
    mutationFn: () => api<InvitationSent>(`/admin/invitations/${encodeURIComponent(inv.id)}/resend`, { method: "POST" }),
    onSuccess: (sent) => {
      onSent(sent);
      refresh();
    },
    meta: { loading: t.sending, success: (sent: InvitationSent) => (sent.sent ? t.sentTo(inv.email) : undefined) },
  });
  const revoke = useMutation({
    mutationFn: () => api(`/admin/invitations/${encodeURIComponent(inv.id)}`, { method: "DELETE" }),
    onSuccess: () => {
      onRevoked();
      refresh();
    },
  });

  return (
    <SettingsPage>
      <IdentityHeader
        media={
          <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-6">
            <MailIcon />
          </span>
        }
        name={inv.email}
        line={t.invitation}
      />
      <SettingsSection title={t.access}>
        <SettingsCard>
          <SettingsItem label={t.orgRole} value={inv.role === "admin" ? t.admin : t.member} />
          <SettingsItem label={ts.interface} value={ts.uiMode[inv.uiMode === "simple" ? "simple" : "full"]} />
          <SettingsItem label={t.status} value={<InvitationState invitation={inv} />} />
        </SettingsCard>
      </SettingsSection>
      {result && <SentNotice result={result} email={inv.email} />}
      <SettingsCard>
        <SettingsItem label={t.resend} disabled={resend.isPending} onClick={() => resend.mutate()} chevron={false} />
        <SettingsItem
          label={t.revoke}
          tone="destructive"
          disabled={revoke.isPending}
          onClick={async () => (await confirmAction({ title: t.revokeTitle(inv.email), description: t.revokeBody, action: t.revoke })) && revoke.mutate()}
        />
      </SettingsCard>
    </SettingsPage>
  );
}

/** Without email configured (or on failure), the link to pass on yourself; a sent invitation is said by a toast. */
function SentNotice({ result, email }: { result: InvitationSent; email: string }) {
  const t = useT(messages);
  const [copied, setCopied] = useState(false);
  if (result.sent) return null;
  return (
    <Alert>
      <AlertTitle>{result.error ?? t.mailOff}</AlertTitle>
      <AlertDescription>
        {t.passLink(email)}
        <Field orientation="horizontal" className="mt-2">
          <Input readOnly value={result.link ?? ""} onFocus={(e) => e.currentTarget.select()} />
          <Button
            variant="outline"
            onClick={async () => {
              await navigator.clipboard.writeText(result.link ?? "");
              setCopied(true);
            }}
          >
            {copied ? t.copied : t.copy}
          </Button>
        </Field>
      </AlertDescription>
    </Alert>
  );
}
