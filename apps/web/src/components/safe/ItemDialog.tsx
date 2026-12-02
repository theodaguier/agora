import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import type { VaultItem, VaultItemSecret } from "@agora/core";
import { CopyIcon, ExternalLinkIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IdentityHeader, SettingsCard, SettingsItem, SettingsPage, SettingsSection } from "@/components/settings/parts";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { confirmAction } from "@/lib/confirm";
import { copyText, toastError } from "@/lib/feedback";
import { usersQuery, vaultSecretQuery } from "@/lib/queries";
import { defineMessages, useT } from "@/i18n";
import { common } from "@agora/core/i18n";
import { domainOf, hrefOf, ItemLogo, safeMessages } from "./shared";

const messages = defineMessages({
  en: {
    show: "Show",
    hide: "Hide",
    copy: "Copy",
    copyLabel: (label: string) => `Copy ${label.toLowerCase()}`,
    open: (site: string) => `Open ${site}`,
    noNotes: "No notes.",
    empty: "Nothing saved.",
    unreachable: "Can't show it for now.",
    removeTitle: (title: string) => `Remove “${title}”?`,
    removeText: "It's deleted from your vault, and bots can no longer use it. This can't be undone.",
    removeSharedText: "It's deleted from your vault: nobody in the organization can use it any more, nor can the bots. This can't be undone.",
    shared: "Shared",
    sharedBy: (name: string) => `Shared by ${name}`,
    othersNote: (name: string) => `Your bots can use it for you. Only ${name} sees its secrets and can change it.`,
    sharedWith: "Shared with",
    organization: "The whole organization",
    grants: "Used without asking",
    grantsNote: "These bots use this login for you without a card, in your conversations and routines.",
    revoke: "Take back",
    revokeTitle: (bot: string) => `Take back ${bot}'s permission?`,
    revokeText: "It will ask you again on a card before using this login. A routine that needs it stops running on its own.",
  },
  fr: {
    show: "Afficher",
    hide: "Masquer",
    copy: "Copier",
    copyLabel: (label: string) => `Copier : ${label.toLowerCase()}`,
    open: (site: string) => `Ouvrir ${site}`,
    noNotes: "Aucune note.",
    empty: "Rien d'enregistré.",
    unreachable: "Affichage impossible pour le moment.",
    removeTitle: (title: string) => `Retirer « ${title} » ?`,
    removeText: "Il est supprimé de ton coffre, et les bots ne peuvent plus s'en servir. C'est définitif.",
    removeSharedText: "Il est supprimé de ton coffre : plus personne dans l'organisation ne peut s'en servir, ni les bots. C'est définitif.",
    shared: "Partagé",
    sharedBy: (name: string) => `Partagé par ${name}`,
    othersNote: (name: string) => `Tes bots peuvent s'en servir pour toi. Seul·e ${name} voit ses secrets et peut le modifier.`,
    sharedWith: "Partagé avec",
    organization: "Toute l'organisation",
    grants: "Utilisé sans demander",
    grantsNote: "Ces bots se servent de cet identifiant pour toi sans carte, dans tes conversations et tes routines.",
    revoke: "Retirer",
    revokeTitle: (bot: string) => `Retirer l'autorisation de ${bot} ?`,
    revokeText: "Il te redemandera sur une carte avant d'utiliser cet identifiant. Une routine qui en a besoin ne tournera plus seule.",
  },
});

type SecretKey = keyof VaultItemSecret;

/**
 * An item opened from the list, in the Coffre-fort's right pane: its details, its secrets shown or
 * copied on demand, then edit or remove. A colleague's shared item (`item.owner`) only shows what it
 * is: its secrets and its changes are its owner's.
 */
export function ItemView({ vaultId, item, onEdit, onRemoved }: { vaultId: string; item: VaultItem; onEdit: () => void; onRemoved: () => void }) {
  const t = useT(messages);
  const s = useT(safeMessages);
  const c = useT(common);
  const qc = useQueryClient();
  // Secrets on screen; they're fetched the first time one is asked for.
  const [shown, setShown] = useState<ReadonlySet<SecretKey>>(new Set());
  const secretQuery = vaultSecretQuery(vaultId, item.id);
  const secret = useQuery({ ...secretQuery, enabled: shown.size > 0 });
  const remove = useMutation({
    mutationFn: () => api(`/vaults/${encodeURIComponent(vaultId)}/items/${encodeURIComponent(item.id)}`, { method: "DELETE" }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["vaults", vaultId, "items"] }), qc.invalidateQueries({ queryKey: ["vaults"], exact: true })]);
      onRemoved();
    },
  });
  const revoke = useMutation({
    mutationFn: (agentId: string) => api(`/vaults/items/${encodeURIComponent(item.id)}/grants/${encodeURIComponent(agentId)}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["vaults"] }),
  });
  const { data: people = [] } = useQuery({ ...usersQuery, enabled: item.sharedWith.length > 0 });

  const theirs = item.owner;
  const toggle = (key: SecretKey) =>
    setShown((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const copySecret = async (key: SecretKey) => {
    try {
      const value = (await qc.fetchQuery(secretQuery))[key];
      if (value) await copyText(value);
      else toastError(new Error(t.empty));
    } catch (e) {
      toastError(e);
    }
  };

  const f = item.fields;
  const domain = domainOf(item.website);
  const rows: { label: string; value: ReactNode; actions?: ReactNode }[] = [];
  const copyButton = (label: string, value: string) => (
    <Button variant="ghost" size="icon-sm" aria-label={t.copyLabel(label)} title={t.copy} onClick={() => void copyText(value)}>
      <CopyIcon />
    </Button>
  );
  const secretRow = (key: SecretKey, label: string) => {
    if (theirs) return;
    const open = shown.has(key);
    const value = secret.data?.[key];
    rows.push({
      label,
      value: !open ? (
        <span aria-label={label} className="tracking-widest text-muted-foreground">
          ••••••••••
        </span>
      ) : secret.isPending ? (
        <Skeleton className="h-4 w-32" />
      ) : secret.isError ? (
        <span className="font-normal text-muted-foreground">{t.unreachable}</span>
      ) : value ? (
        <span className={key === "notes" ? "whitespace-pre-wrap" : "font-mono break-all"}>{value}</span>
      ) : (
        <span className="font-normal text-muted-foreground">{key === "notes" ? t.noNotes : t.empty}</span>
      ),
      actions: (
        <>
          <Button variant="ghost" size="sm" onClick={() => toggle(key)}>
            {open ? t.hide : t.show}
          </Button>
          {key !== "notes" && (
            <Button variant="ghost" size="sm" onClick={() => void copySecret(key)}>
              {t.copy}
            </Button>
          )}
        </>
      ),
    });
  };
  const plainRow = (label: string, value: string | undefined, copy = false) => {
    if (value) rows.push({ label, value, actions: copy ? copyButton(label, value) : undefined });
  };

  if (item.kind === "login") {
    if (item.website)
      rows.push({
        label: s.field.website,
        value: domain ?? item.website,
        actions: (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t.open(domain ?? item.website)}
            title={t.open(domain ?? item.website)}
            nativeButton={false}
            render={<a href={hrefOf(item.website)} target="_blank" rel="noreferrer" />}
          >
            <ExternalLinkIcon />
          </Button>
        ),
      });
    plainRow(s.field.username, f.username, true);
    secretRow("password", s.field.password);
  } else if (item.kind === "card") {
    plainRow(s.field.holder, f.holder);
    if (f.last4) rows.push({ label: s.field.card, value: s.cardEnding(f.brand ?? "", f.last4) });
    plainRow(s.field.expiry, f.expiry);
    secretRow("number", s.field.number);
    secretRow("cvc", s.field.cvc);
  } else {
    plainRow(s.field.name, f.name);
    plainRow(s.field.email, f.email, true);
    plainRow(s.field.phone, f.phone, true);
    plainRow(s.field.address, f.address, true);
    plainRow(s.field.company, f.company);
  }
  if (item.hasNotes) secretRow("notes", s.field.notes);
  // Its owner sees with whom it is shared.
  if (!theirs && (item.shared || item.sharedWith.length))
    rows.push({ label: t.sharedWith, value: item.shared ? t.organization : item.sharedWith.map((id) => people.find((p) => p.id === id)?.name ?? "…").join(", ") });

  return (
    <SettingsPage>
      <IdentityHeader
        media={<ItemLogo item={item} className="size-14 rounded-xl" />}
        name={item.title}
        line={theirs ? t.sharedBy(theirs.name) : s.kinds[item.kind]}
        action={!theirs && (item.shared || item.sharedWith.length > 0) ? <Badge variant="secondary">{t.shared}</Badge> : undefined}
      />
      {rows.length > 0 && (
        <SettingsCard>
          {rows.map((row) => (
            <Item size="xs" role="listitem" key={row.label} className="min-h-10.5 flex-nowrap">
              <ItemContent className="min-w-0">
                <ItemDescription className="text-xs">{row.label}</ItemDescription>
                <ItemTitle className="w-full min-w-0 text-ui font-normal break-words">{row.value}</ItemTitle>
              </ItemContent>
              {row.actions && <ItemActions>{row.actions}</ItemActions>}
            </Item>
          ))}
        </SettingsCard>
      )}
      {item.grants.length > 0 && (
        <SettingsSection title={t.grants}>
          <SettingsCard>
            {item.grants.map((g) => (
              <SettingsItem key={g.agentId} label={g.agentName}>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={revoke.isPending}
                  onClick={async () => (await confirmAction({ title: t.revokeTitle(g.agentName), description: t.revokeText, action: t.revoke })) && revoke.mutate(g.agentId)}
                >
                  {t.revoke}
                </Button>
              </SettingsItem>
            ))}
          </SettingsCard>
          <p className="px-1 text-xs text-muted-foreground">{t.grantsNote}</p>
        </SettingsSection>
      )}
      {theirs ? (
        <p className="px-1 text-xs text-muted-foreground">{t.othersNote(theirs.name)}</p>
      ) : (
        <>
          <SettingsCard>
            <SettingsItem label={c.edit} onClick={onEdit} />
            <SettingsItem
              label={c.remove}
              tone="destructive"
              disabled={remove.isPending}
              onClick={async () =>
                (await confirmAction({ title: t.removeTitle(item.title), description: item.shared || item.sharedWith.length ? t.removeSharedText : t.removeText, action: c.remove })) && remove.mutate()
              }
            />
          </SettingsCard>
          {item.kind !== "contact" && <p className="px-1 text-xs text-muted-foreground">{s.botsNote}</p>}
        </>
      )}
    </SettingsPage>
  );
}
