import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { AuthActions, AuthHeader, AuthLinks, AuthScreen } from "@/components/auth/AuthScreen";
import { SettingsCard, SettingsField } from "@/components/settings/parts";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { defineMessages, useT } from "@/i18n";
import { common } from "@agora/core/i18n";
import { authClient } from "@/lib/auth";

const messages = defineMessages({
  en: {
    title: "Forgot your password?",
    hint: "Enter your account's email: we'll send you a link to choose a new one.",
    email: "Email",
    emailPlaceholder: "name@example.com",
    sending: "Sending…",
    send: "Send the link",
    tooMany: "Too many requests. Try again in a minute.",
    sentTitle: "Check your inbox",
    sent: (email: string) => `If an account exists for ${email}, a link to reset your password is on its way. It's valid for one hour.`,
    backToLogin: "Back to sign in",
  },
  fr: {
    title: "Mot de passe oublié ?",
    hint: "Indique l'e-mail de ton compte : tu recevras un lien pour en choisir un nouveau.",
    email: "E-mail",
    emailPlaceholder: "prenom@exemple.com",
    sending: "Envoi…",
    send: "Envoyer le lien",
    tooMany: "Trop de demandes. Réessaie dans une minute.",
    sentTitle: "Consulte ta boîte mail",
    sent: (email: string) => `Si un compte existe pour ${email}, un lien pour réinitialiser ton mot de passe vient d'être envoyé. Il est valable une heure.`,
    backToLogin: "Retour à la connexion",
  },
});

/** Public: asks for a reset link. The answer is the same whether the address has an account or not. */
export function ForgotPassword() {
  const t = useT(messages);
  const c = useT(common);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (sentTo) {
    return (
      <AuthScreen>
        <AuthHeader title={t.sentTitle} text={t.sent(sentTo)} />
        <AuthActions>
          <Button variant="secondary" className="w-full" nativeButton={false} render={<Link to="/login" />}>
            {t.backToLogin}
          </Button>
        </AuthActions>
      </AuthScreen>
    );
  }

  return (
    <AuthScreen>
      <AuthHeader title={t.title} text={t.hint} />
      <form
        className="flex flex-col gap-7"
        onSubmit={async (e) => {
          e.preventDefault();
          const email = String(new FormData(e.currentTarget).get("email")).trim();
          setPending(true);
          setError(null);
          const { error } = await authClient.requestPasswordReset({ email }).finally(() => setPending(false));
          if (!error) setSentTo(email);
          else setError(error.status === 429 ? t.tooMany : c.unknownError);
        }}
      >
        <div className="flex flex-col gap-2.5">
          <SettingsCard>
            <SettingsField label={t.email} id="forgot-email" name="email" type="email" required autoComplete="email" autoFocus placeholder={t.emailPlaceholder} aria-invalid={!!error || undefined} />
          </SettingsCard>
          {error && <FieldError className="px-1">{error}</FieldError>}
        </div>
        <AuthActions>
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? t.sending : t.send}
          </Button>
          <AuthLinks>
            <Button variant="link" className="text-muted-foreground" nativeButton={false} render={<Link to="/login" />}>
              {t.backToLogin}
            </Button>
          </AuthLinks>
        </AuthActions>
      </form>
    </AuthScreen>
  );
}
