import { useOrgTitle } from "@/lib/org";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { AuthActions, AuthHeader, AuthScreen } from "@/components/auth/AuthScreen";
import { LockIcon } from "@/components/icons";
import { AvatarField, useProfileFieldRows, type AvatarChange } from "@/components/ProfileFields";
import { SettingsCard, SettingsField, SettingsItem, SettingsSection } from "@/components/settings/parts";
import { readProfile } from "@/lib/profile";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { api, ApiError, uploadAvatar } from "@/lib/api";
import { defineMessages, useT } from "@/i18n";
import { common } from "@agora/core/i18n";

const messages = defineMessages({
  en: {
    unreachable: "Server unreachable",
    unreachableHint: "Your invitation isn't the problem. Try again in a moment.",
    retrying: "Retrying…",
    unavailable: "Invitation unavailable",
    goToLogin: "Go to sign in",
    mismatch: "The two passwords don't match.",
    createFailed: "Couldn't create the account.",
    welcome: (org: string) => `Welcome to ${org}`,
    hint: "Create your profile and choose your password.",
    email: "Email",
    password: "Password",
    passwordPlaceholder: "10 characters min.",
    confirm: "Confirm password",
    creating: "Creating account…",
    create: "Create my account",
    profile: "Profile",
    account: "Account",
  },
  fr: {
    unreachable: "Serveur injoignable",
    unreachableHint: "Ton invitation n'est pas en cause. Réessaie dans un instant.",
    retrying: "Nouvel essai…",
    unavailable: "Invitation indisponible",
    goToLogin: "Aller à la connexion",
    mismatch: "Les deux mots de passe ne correspondent pas.",
    createFailed: "Création du compte impossible.",
    welcome: (org: string) => `Bienvenue sur ${org}`,
    hint: "Crée ton profil et choisis ton mot de passe.",
    email: "E-mail",
    password: "Mot de passe",
    passwordPlaceholder: "10 caractères min.",
    confirm: "Confirmation",
    creating: "Création du compte…",
    create: "Créer mon compte",
    profile: "Profil",
    account: "Compte",
  },
});

type OpenInvitation = { email: string };

/** Page for the link received by email: the invitee completes their profile and picks a password. */
export function Invite() {
  const { token } = useParams({ from: "/invite/$token" });
  const navigate = useNavigate();
  const orgName = useOrgTitle();
  const t = useT(messages);
  const c = useT(common);
  const invitation = useQuery({
    queryKey: ["invitation", token],
    queryFn: () => api<OpenInvitation>(`/invitations/${encodeURIComponent(token)}`),
    // An invalid or expired link (4xx) is final; an unreachable server deserves a few retries.
    retry: (count, err) => !isDefinitive(err) && count < 2,
    staleTime: Infinity,
  });
  const [photo, setPhoto] = useState<AvatarChange>(undefined);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const profileRows = useProfileFieldRows("invite");
  if (invitation.isPending) {
    return (
      <AuthScreen>
        <Spinner className="self-center" />
      </AuthScreen>
    );
  }
  if (invitation.isError && !isDefinitive(invitation.error)) {
    return (
      <AuthScreen>
        <AuthHeader title={t.unreachable} text={t.unreachableHint} />
        <AuthActions>
          <Button variant="secondary" className="w-full" disabled={invitation.isFetching} onClick={() => invitation.refetch()}>
            {invitation.isFetching ? t.retrying : c.retry}
          </Button>
        </AuthActions>
      </AuthScreen>
    );
  }
  if (invitation.isError) {
    return (
      <AuthScreen>
        <AuthHeader title={t.unavailable} text={invitation.error.message} />
        <AuthActions>
          <Button variant="secondary" className="w-full" onClick={() => navigate({ to: "/login" })}>
            {t.goToLogin}
          </Button>
        </AuthActions>
      </AuthScreen>
    );
  }

  const data = invitation.data;
  return (
    <AuthScreen>
      <AuthHeader title={t.welcome(orgName)} text={t.hint} />
      <form
        className="flex flex-col gap-7"
        onInput={(e) => {
          const form = new FormData(e.currentTarget);
          setName(`${form.get("firstName") ?? ""} ${form.get("lastName") ?? ""}`.trim());
        }}
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const password = String(form.get("password"));
          if (password !== String(form.get("confirm"))) return setError(t.mismatch);
          setPending(true);
          setError(null);
          try {
            await api(`/invitations/${encodeURIComponent(token)}/accept`, {
              method: "POST",
              body: JSON.stringify({ ...readProfile(form), password }),
            });
          } catch (err) {
            setPending(false);
            return setError(err instanceof Error ? err.message : t.createFailed);
          }
          // The account exists and the session is open: a rejected photo must not block onboarding.
          if (photo) await uploadAvatar(photo).catch(() => {});
          navigate({ to: "/" });
        }}
      >
        <SettingsSection title={t.profile}>
          <SettingsCard>
            <AvatarField row id={data.email} name={name} current={null} value={photo} onChange={setPhoto} />
            {profileRows}
          </SettingsCard>
        </SettingsSection>
        <SettingsSection title={t.account}>
          <SettingsCard>
            <SettingsItem label={t.email} chevron={false}>
              <span className="min-w-0 truncate text-muted-foreground">{data.email}</span>
              <LockIcon className="size-4 shrink-0 text-muted-foreground" />
            </SettingsItem>
            <SettingsField label={t.password} id="invite-password" name="password" type="password" required minLength={10} autoComplete="new-password" placeholder={t.passwordPlaceholder} />
            <SettingsField label={t.confirm} id="invite-confirm" name="confirm" type="password" required minLength={10} autoComplete="new-password" aria-invalid={error === t.mismatch || undefined} />
          </SettingsCard>
          {error && <FieldError className="px-1">{error}</FieldError>}
        </SettingsSection>
        <AuthActions>
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? t.creating : t.create}
          </Button>
        </AuthActions>
      </form>
    </AuthScreen>
  );
}

/** 4xx: invalid, expired or already used link. Everything else (network, 5xx, proxy) is transient. */
function isDefinitive(err: unknown) {
  return err instanceof ApiError && err.status >= 400 && err.status < 500;
}
