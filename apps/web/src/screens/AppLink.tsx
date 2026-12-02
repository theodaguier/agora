import { Link, useParams } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AuthActions, AuthHeader, AuthScreen } from "@/components/auth/AuthScreen";
import { Button } from "@/components/ui/button";
import { defineMessages, useT } from "@/i18n";
import { authClient } from "@/lib/auth";

const messages = defineMessages({
  en: {
    invalidTitle: "Link no longer valid",
    invalid: "This link has expired or your iPhone is no longer linked. Sign in with your password, or ask your assistant for a new link.",
    signIn: "Sign in",
  },
  fr: {
    invalidTitle: "Lien plus valable",
    invalid: "Ce lien a expiré ou ton iPhone n'est plus lié. Connecte-toi avec ton mot de passe, ou demande un nouveau lien à ton assistant.",
    signIn: "Se connecter",
  },
});

/** What the token says (API app-links.ts), read without trusting it: the API checks the signature. */
function readToken(token: string): { userId: string; path: string } | null {
  try {
    const payload = token.split(".")[0]!.replace(/-/g, "+").replace(/_/g, "/");
    const { u, p } = JSON.parse(atob(payload));
    return typeof u === "string" && typeof p === "string" && /^\/(?:c\/[\w-]+(?:\/screen)?)?$/.test(p) ? { userId: u, path: p } : null;
  } catch {
    return null;
  }
}

/** Opens a session with the link's token (API app-links.ts): where to go, or null when it's refused. */
async function openLink(token: string) {
  const res = await fetch("/api/auth/app-link", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  }).catch(() => null);
  const body = res?.ok ? ((await res.json().catch(() => null)) as { path?: string } | null) : null;
  return body?.path ?? null;
}

/**
 * A link to the app sent to someone's iMessage: Safari on their phone has no session. It signs them in
 * and goes on at once (already signed in as them, straight on). The session is opened by this page's
 * script, never by the server on a plain GET: a crawler reading the HTML signs nobody in.
 */
export function AppLink() {
  const { token } = useParams({ from: "/o/$token" });
  const t = useT(messages);
  const [invalid, setInvalid] = useState(!readToken(token));
  // Once per page: StrictMode runs effects twice in development.
  const started = useRef(false);

  useEffect(() => {
    const link = readToken(token);
    if (!link || started.current) return;
    started.current = true;
    void (async () => {
      const { data } = await authClient.getSession().catch(() => ({ data: null }));
      const path = data?.user.id === link.userId ? link.path : await openLink(token);
      // A full load: the app starts with the new session.
      if (path) window.location.replace(path);
      else setInvalid(true);
    })();
  }, [token]);

  if (!invalid) return <AuthScreen>{null}</AuthScreen>;
  return (
    <AuthScreen>
      <AuthHeader title={t.invalidTitle} text={t.invalid} />
      <AuthActions>
        <Button nativeButton={false} variant="secondary" render={<Link to="/login" />} className="w-full">
          {t.signIn}
        </Button>
      </AuthActions>
    </AuthScreen>
  );
}
