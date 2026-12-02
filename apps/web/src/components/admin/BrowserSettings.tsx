import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BrowserExitStatus, BrowserExitTest, BrowserSettingsDto, SshHostDto } from "@agora/core";
import { sshAddress } from "@agora/core";
import { OptionSelect } from "@/components/Pickers";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { toneDot, toneText } from "@/components/views/tone";
import { defineMessages, useT } from "@/i18n";
import { api } from "@/lib/api";
import { openSettings } from "@/lib/settings";
import { cn } from "@/lib/utils";
import { ErrorText, LoadFailed, Loading, SectionHeader } from "./ui";

const browserQuery = { queryKey: ["admin", "browser"], queryFn: () => api<BrowserSettingsDto>("/admin/browser") };
const hostsQuery = { queryKey: ["admin", "ssh"], queryFn: () => api<SshHostDto[]>("/admin/ssh") };

const DIRECT = "direct";

const messages = defineMessages({
  en: {
    title: "Browser",
    intro: "The agents' web browser opens sites from the server. Some refuse its address (Instagram, for one): send it through one of your SSH machines instead.",
    exit: "Way out to the internet",
    exitHelp: "The machine opens the pages for the browser through an SSH tunnel. The agents no longer get it for their own SSH commands.",
    direct: "Straight from the server",
    untested: (name: string) => `${name} (not tested)`,
    noMachine: "No SSH machine yet.",
    addMachine: "Add one",
    status: {
      direct: "The browser goes out from the server's address.",
      idle: "The tunnel opens the next time an agent uses the browser.",
      open: "Tunnel open.",
      error: (e: string) => `Tunnel closed: ${e}`,
    },
    test: "Test",
    testing: "Testing…",
    seen: (ip: string, machine: boolean) => `Sites see ${ip}${machine ? ", the machine's address." : ", the server's address."}`,
    saved: "Saved: the browsers take it at their next start.",
  },
  fr: {
    title: "Navigateur",
    intro: "Le navigateur des agents ouvre les sites depuis le serveur. Certains refusent son adresse (Instagram, par exemple) : fais-le passer par une de tes machines SSH.",
    exit: "Sortie vers Internet",
    exitHelp: "La machine ouvre les pages pour le navigateur, par un tunnel SSH. Les agents ne l'ont plus pour leurs propres commandes SSH.",
    direct: "Directement depuis le serveur",
    untested: (name: string) => `${name} (pas testée)`,
    noMachine: "Aucune machine SSH pour l'instant.",
    addMachine: "En ajouter une",
    status: {
      direct: "Le navigateur sort avec l'adresse du serveur.",
      idle: "Le tunnel s'ouvre la prochaine fois qu'un agent utilise le navigateur.",
      open: "Tunnel ouvert.",
      error: (e: string) => `Tunnel fermé : ${e}`,
    },
    test: "Tester",
    testing: "Test en cours…",
    seen: (ip: string, machine: boolean) => `Les sites voient ${ip}${machine ? ", l'adresse de la machine." : ", l'adresse du serveur."}`,
    saved: "Enregistré : les navigateurs le prennent à leur prochain démarrage.",
  },
});

/** Settings › Browser (apps/api browser-exit.ts): where the agents' browsers go out to the internet. */
export function BrowserSettings() {
  const t = useT(messages);
  const qc = useQueryClient();
  const { data, isPending, error, refetch } = useQuery(browserQuery);
  const { data: hosts = [] } = useQuery(hostsQuery);
  const save = useMutation({
    mutationFn: (exitHostId: string | null) => api<BrowserSettingsDto>("/admin/browser", { method: "PUT", body: JSON.stringify({ exitHostId }) }),
    onSuccess: (next) => qc.setQueryData(browserQuery.queryKey, next),
    meta: { success: t.saved },
  });
  const test = useMutation({
    mutationFn: () => api<BrowserExitTest>("/admin/browser/test", { method: "POST" }),
    onSettled: () => qc.invalidateQueries({ queryKey: browserQuery.queryKey }),
    meta: { error: false },
  });

  if (isPending) return <Loading />;
  if (error || !data) return <LoadFailed error={error} onRetry={() => refetch()} />;

  // Only a tested machine can carry it (its host key is pinned); the others show, unselectable here.
  const options = [{ value: DIRECT, label: t.direct }, ...hosts.map((h) => ({ value: h.id, label: h.hostKeyFingerprint ? h.name : t.untested(h.name) }))];
  const value = data.exitHostId && hosts.some((h) => h.id === data.exitHostId) ? data.exitHostId : DIRECT;
  const chosen = hosts.find((h) => h.id === value);
  const result = test.data;

  return (
    <>
      <SectionHeader title={t.title} text={t.intro} />
      <Card>
        <CardContent>
          <FieldGroup>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="browser-exit">{t.exit}</FieldLabel>
                <FieldDescription>{chosen ? `${sshAddress(chosen)}. ${t.exitHelp}` : t.exitHelp}</FieldDescription>
              </FieldContent>
              <OptionSelect
                id="browser-exit"
                className="w-56"
                options={options}
                value={value}
                disabled={save.isPending}
                onValueChange={(v) => {
                  test.reset();
                  if (v !== value) save.mutate(v === DIRECT ? null : v);
                }}
              />
            </Field>
            {!hosts.length && (
              <p className="text-ui text-muted-foreground">
                {t.noMachine}{" "}
                <Button variant="link" className="h-auto p-0" onClick={() => openSettings("machines")}>
                  {t.addMachine}
                </Button>
              </p>
            )}
            <ExitStatus status={data.status} />
            {result && (
              <p className={cn("text-ui", result.ok ? "text-muted-foreground" : toneText.danger)}>{result.ok ? t.seen(result.ip, result.via === "machine") : result.error}</p>
            )}
            <ErrorText error={save.error ?? test.error} />
          </FieldGroup>
        </CardContent>
        <CardFooter className="justify-end">
          <Button variant="outline" disabled={test.isPending} onClick={() => test.mutate()}>
            {test.isPending ? t.testing : t.test}
          </Button>
        </CardFooter>
      </Card>
    </>
  );
}

function ExitStatus({ status }: { status: BrowserExitStatus }) {
  const t = useT(messages);
  const tone = status.state === "open" ? "success" : status.state === "error" ? "danger" : "neutral";
  const text = status.state === "error" ? t.status.error(status.error) : t.status[status.state];
  return (
    <p className={cn("flex items-center gap-2 text-ui", toneText[tone])}>
      <span className={cn("size-1.5 shrink-0 rounded-full", toneDot[tone])} />
      {text}
    </p>
  );
}
