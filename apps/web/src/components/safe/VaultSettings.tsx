import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { VaultSummary } from "@agora/core";
import { ErrorText } from "@/components/admin/ui";
import { AgentTargets } from "@/components/marketplace/AgentTargets";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { IdentityHeader, SettingsPage } from "@/components/settings/parts";
import { UserIcon } from "@/components/icons";
import { FieldDescription, FieldGroup, FieldLegend, FieldSet } from "@/components/ui/field";
import { api } from "@/lib/api";
import { agentsQuery } from "@/lib/queries";
import { defineMessages, useT } from "@/i18n";
import { common } from "@agora/core/i18n";

const messages = defineMessages({
  en: {
    title: "Your vault",
    text: "Only you see it. Share an item from its own page.",
    bots: "Allowed bots",
    botsHint: "They read your vault, and what the organization shares, when you talk to them. Using a password always asks you first. A new bot is allowed from the start.",
    noBots: "No bots to choose from.",
  },
  fr: {
    title: "Ton coffre",
    text: "Visible par toi seul·e. Un élément se partage depuis sa fiche.",
    bots: "Bots autorisés",
    botsHint: "Ils lisent ton coffre, et ce que l'organisation partage, quand tu leur parles. Utiliser un mot de passe demande toujours ton accord. Un nouveau bot est autorisé d'office.",
    noBots: "Aucun bot à choisir.",
  },
});

/**
 * The person's vault settings, in the Coffre-fort's right pane: the bots that may read it. Every bot
 * may unless unticked here (`excludedAgentIds`), so a new bot is allowed from the start.
 */
export function VaultSettings({ vault }: { vault: VaultSummary }) {
  const t = useT(messages);
  const c = useT(common);
  const qc = useQueryClient();
  const [excluded, setExcluded] = useState<string[]>(vault.excludedAgentIds);
  const myBots = useQuery(agentsQuery);
  const choosable = (myBots.data ?? []).map((a) => ({ id: a.id, name: a.name, avatarShape: a.avatar.shape, avatarColor: a.avatar.color, hermesProfile: "" }));
  const allowed = choosable.filter((a) => !excluded.includes(a.id)).map((a) => a.id);
  const dirty = [...new Set(excluded)].sort().join() !== [...new Set(vault.excludedAgentIds)].sort().join();

  const save = useMutation({
    mutationFn: () => api<VaultSummary>(`/vaults/${encodeURIComponent(vault.id)}`, { method: "PATCH", body: JSON.stringify({ excludedAgentIds: excluded }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["vaults"], exact: true }),
    // The settings stay on screen once saved: the toast says it went through.
    meta: { error: false, success: c.saved },
  });

  return (
    <SettingsPage>
      <IdentityHeader
        media={
          <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-6">
            <UserIcon />
          </span>
        }
        name={t.title}
        line={t.text}
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Card>
          <CardContent>
            <FieldGroup>
              {myBots.isError || (!myBots.isPending && !choosable.length) ? (
                <FieldSet className="gap-1">
                  <FieldLegend variant="label" className="mb-0">
                    {t.bots}
                  </FieldLegend>
                  <FieldDescription>{t.noBots}</FieldDescription>
                </FieldSet>
              ) : (
                <AgentTargets
                  legend={t.bots}
                  hint={t.botsHint}
                  value={allowed}
                  // Bots this person can't see (no longer theirs) keep their exclusion.
                  onChange={(ids) => setExcluded([...excluded.filter((id) => !choosable.some((a) => a.id === id)), ...choosable.filter((a) => !ids.includes(a.id)).map((a) => a.id)])}
                  agents={choosable}
                  loading={myBots.isPending}
                />
              )}
              <ErrorText error={save.error} />
            </FieldGroup>
          </CardContent>
          <CardFooter className="justify-end">
            <Button type="submit" disabled={save.isPending || !dirty}>
              {save.isPending ? c.saving : c.save}
            </Button>
          </CardFooter>
        </Card>
      </form>
    </SettingsPage>
  );
}
