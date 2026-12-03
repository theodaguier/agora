import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { AuthActions, AuthHeader, AuthScreen } from "@/components/auth/AuthScreen";
import { SettingsCard, SettingsField } from "@/components/settings/parts";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { defineMessages, useT } from "@/i18n";

const messages = defineMessages({
  en: {
    title: "Open Agora",
    hint: "The address of your organization's Agora.",
    address: "Address",
    connect: "Continue",
    connecting: "Connecting…",
    invalid: "This isn't a web address.",
    unreachable: "No Agora answers at this address.",
  },
  fr: {
    title: "Ouvrir Agora",
    hint: "L'adresse de l'Agora de ton organisation.",
    address: "Adresse",
    connect: "Continuer",
    connecting: "Connexion…",
    invalid: "Ce n'est pas une adresse web.",
    unreachable: "Aucun Agora ne répond à cette adresse.",
  },
});

type ConnectError = "invalid" | "unreachable";

/**
 * The desktop app's own page (the rest is the instance's web app): which Agora to open. The shell
 * checks the address answers as an Agora, remembers it and loads it in this window.
 */
export function Connect() {
  const t = useT(messages);
  const [server, setServer] = useState("");
  const [error, setError] = useState<ConnectError | null>(null);
  const [pending, setPending] = useState(false);

  // Switching from another Agora: its address is already there.
  useEffect(() => {
    void invoke<string | null>("current_server").then((url) => url && setServer(new URL(url).host));
  }, []);

  return (
    <AuthScreen>
      <AuthHeader title={t.title} text={t.hint} />
      <form
        className="flex flex-col gap-7"
        onSubmit={async (e) => {
          e.preventDefault();
          setPending(true);
          setError(null);
          // On success the window leaves this page for the instance: nothing more to do here.
          await invoke("connect", { server }).catch((err: unknown) => {
            setError(err === "invalid" ? "invalid" : "unreachable");
            setPending(false);
          });
        }}
      >
        <div className="flex flex-col gap-2.5">
          <SettingsCard>
            <SettingsField
              label={t.address}
              id="server"
              name="server"
              type="text"
              inputMode="url"
              autoComplete="url"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              required
              autoFocus
              placeholder="agora.acme.com"
              value={server}
              onChange={(e) => setServer(e.target.value)}
              aria-invalid={!!error || undefined}
            />
          </SettingsCard>
          {error && <FieldError className="px-1">{t[error]}</FieldError>}
        </div>
        <AuthActions>
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? t.connecting : t.connect}
          </Button>
        </AuthActions>
      </form>
    </AuthScreen>
  );
}
