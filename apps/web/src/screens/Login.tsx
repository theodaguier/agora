import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { AuthActions, AuthHeader, AuthLinks, AuthScreen } from "@/components/auth/AuthScreen";
import { SettingsCard, SettingsField, SettingsItem } from "@/components/settings/parts";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { TotpInput } from "@/components/TotpInput";
import { useT } from "@/i18n";
import { auth, common } from "@agora/core/i18n";
import { authClient } from "@/lib/auth";
import { useOrgTitle } from "@/lib/org";

/** better-auth errors come back in English from the library: map them to a localized message by code/status. */
type LoginError = "invalid" | "tooMany" | "unknown";
const loginError = (e: { status?: number; code?: string }): LoginError =>
  e.status === 429 ? "tooMany" : e.status === 401 || e.code?.startsWith("INVALID_") ? "invalid" : e.status && e.status >= 500 ? "unknown" : "invalid";

/** A shared artifact sent here for a session (`/s/<token>`, served by the API): back to it once signed in. */
const sharedLink = () => {
  const next = new URLSearchParams(window.location.search).get("redirect");
  return next && /^\/s\/[\w-]+$/.test(next) ? next : null;
};

export function Login() {
  const navigate = useNavigate();
  const done = () => {
    const next = sharedLink();
    if (next) window.location.assign(next);
    else navigate({ to: "/" });
  };
  const t = useT(auth);
  const c = useT(common);
  const [error, setError] = useState<LoginError | null>(null);
  const [pending, setPending] = useState(false);
  const [twoFactor, setTwoFactor] = useState(false);
  const orgName = useOrgTitle();

  if (twoFactor) return <TwoFactorStep onBack={() => setTwoFactor(false)} onDone={done} />;

  return (
    <AuthScreen>
      <AuthHeader title={t.title(orgName)} text={t.hint} />
      <form
        className="flex flex-col gap-7"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          setPending(true);
          setError(null);
          const { data, error } = await authClient.signIn
            .email({
              email: String(form.get("email")),
              password: String(form.get("password")),
            })
            .finally(() => setPending(false));
          if (error) setError(loginError(error));
          // Two-step sign-in on for this account: no session yet, the code comes next.
          else if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) setTwoFactor(true);
          else done();
        }}
      >
        <div className="flex flex-col gap-2.5">
          <SettingsCard>
            <SettingsField label={t.email} id="login-email" name="email" type="email" autoComplete="email" required autoFocus placeholder={t.emailPlaceholder} aria-invalid={!!error || undefined} />
            <SettingsField label={t.password} id="login-password" name="password" type="password" autoComplete="current-password" required placeholder="••••••••" aria-invalid={!!error || undefined} />
          </SettingsCard>
          {error && <FieldError className="px-1">{error === "unknown" ? c.unknownError : t[error]}</FieldError>}
        </div>
        <AuthActions>
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? t.signingIn : t.signIn}
          </Button>
          <AuthLinks>
            <Button variant="link" className="text-muted-foreground" nativeButton={false} render={<Link to="/forgot-password" />}>
              {t.forgot}
            </Button>
          </AuthLinks>
        </AuthActions>
      </form>
    </AuthScreen>
  );
}

type CodeError = "invalidCode" | "expiredChallenge" | "tooMany" | "unknown";
const codeError = (e: { status?: number; code?: string }): CodeError =>
  e.status === 429
    ? "tooMany"
    : e.code === "INVALID_TWO_FACTOR_COOKIE" || e.code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE"
      ? "expiredChallenge"
      : e.status && e.status >= 500
        ? "unknown"
        : "invalidCode";

/** Second step of the sign-in: authenticator code, or one of the backup codes. */
function TwoFactorStep({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const t = useT(auth);
  const c = useT(common);
  const [backup, setBackup] = useState(false);
  const [trust, setTrust] = useState(false);
  const [error, setError] = useState<CodeError | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <AuthScreen>
      <AuthHeader title={t.twoFactorTitle} text={backup ? t.backupHint : t.twoFactorHint} />
      <form
        className="flex flex-col gap-7"
        onSubmit={async (e) => {
          e.preventDefault();
          const code = String(new FormData(e.currentTarget).get("code")).replace(/\s/g, "");
          setPending(true);
          setError(null);
          const { error } = await (backup
            ? authClient.twoFactor.verifyBackupCode({ code, trustDevice: trust })
            : authClient.twoFactor.verifyTotp({ code, trustDevice: trust })
          ).finally(() => setPending(false));
          if (error) setError(codeError(error));
          else onDone();
        }}
      >
        <div className="flex flex-col gap-2.5">
          {backup ? (
            <SettingsCard>
              <SettingsField key="backup" label={t.backupCode} id="login-backup" name="code" autoFocus autoComplete="one-time-code" maxLength={32} required placeholder="xxxxx-xxxxx" aria-invalid={!!error || undefined} />
            </SettingsCard>
          ) : (
            <TotpInput key="totp" id="login-code" invalid={!!error} label={t.code} />
          )}
          {error && <FieldError className="px-1">{error === "unknown" ? c.unknownError : t[error]}</FieldError>}
        </div>
        <SettingsCard>
          <SettingsItem label={<label htmlFor="trust-device">{t.trustDevice}</label>}>
            <Switch id="trust-device" checked={trust} onCheckedChange={setTrust} />
          </SettingsItem>
        </SettingsCard>
        <AuthActions>
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? t.verifying : t.verify}
          </Button>
          <AuthLinks split>
            <Button
              type="button"
              variant="link"
              className="text-muted-foreground"
              onClick={() => {
                setBackup(!backup);
                setError(null);
              }}
            >
              {backup ? t.useApp : t.useBackup}
            </Button>
            <Button type="button" variant="link" className="text-muted-foreground" onClick={onBack}>
              {t.back}
            </Button>
          </AuthLinks>
        </AuthActions>
      </form>
    </AuthScreen>
  );
}
