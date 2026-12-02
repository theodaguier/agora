import { useQuery } from "@tanstack/react-query";
import { AgentAvatar } from "@/components/AgentAvatar";
import { IMessageQr, smsUrl } from "@/components/IMessageLink";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { defineMessages, useT } from "@/i18n";
import { orgQuery } from "@/lib/org";
import { AuthPage } from "./ForgotPassword";

const messages = defineMessages({
  en: {
    title: "Link your iPhone",
    help: (org: string) =>
      `Write to your ${org} assistant from Messages. On your iPhone, tap the button: Messages opens with the message ready, just send it. On a computer, scan the code with your iPhone's camera.`,
    open: "Open Messages",
    orSend: (address: string) => `Or send this code to ${address}:`,
    brokenTitle: "Incomplete link",
    broken: "This link is missing its code. Ask the person who sent it for a new one.",
  },
  fr: {
    title: "Lie ton iPhone",
    help: (org: string) =>
      `Écris à ton assistant ${org} depuis Messages. Sur ton iPhone, touche le bouton : Messages s'ouvre avec le message prêt, il n'y a plus qu'à l'envoyer. Sur un ordinateur, scanne le code avec l'appareil photo de ton iPhone.`,
    open: "Ouvrir Messages",
    orSend: (address: string) => `Ou envoie ce code à ${address} :`,
    brokenTitle: "Lien incomplet",
    broken: "Il manque le code dans ce lien. Demandes-en un nouveau à la personne qui te l'a envoyé.",
  },
});

/**
 * The page an admin passes on to link a colleague's iPhone (API imessageShareLink): public, the
 * organization's address and the code ride in the fragment. Sending the code from the phone is the proof.
 */
export function IMessageInvite() {
  const t = useT(messages);
  const org = useQuery(orgQuery);
  const params = new URLSearchParams(window.location.hash.slice(1));
  const address = params.get("to");
  const code = params.get("code");
  const url = address && code ? smsUrl(address, code) : null;

  return (
    <AuthPage>
      <Card className="w-full max-w-sm">
        <CardHeader>
          <AgentAvatar agent={{ avatar: { shape: "bean", color: "#9a6a4b" } }} className="size-9" />
          <CardTitle>{url ? t.title : t.brokenTitle}</CardTitle>
          <CardDescription>{url ? t.help(org.data?.name ?? "Agora") : t.broken}</CardDescription>
        </CardHeader>
        {url && (
          <CardContent className="flex flex-col gap-4">
            <Button nativeButton={false} render={<a href={url} />} className="w-full">
              {t.open}
            </Button>
            <IMessageQr url={url} />
            <div className="flex flex-col items-center gap-1 text-center">
              <p className="text-sm text-muted-foreground">{t.orSend(address!)}</p>
              <p className="font-mono text-2xl font-semibold tracking-widest select-all">{code}</p>
            </div>
          </CardContent>
        )}
      </Card>
    </AuthPage>
  );
}
