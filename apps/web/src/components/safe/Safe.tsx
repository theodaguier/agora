import { useQueries, useQuery } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { useState } from "react";
import { VAULT_ITEM_KINDS, type VaultItem, type VaultItemKind, type VaultSummary } from "@agora/core";
import { LoadError, Loading } from "@/components/admin/ui";
import { SECRET_NEW, TechnicalSecretPane, TechnicalSecretsGroup, technicalSecrets } from "@/components/admin/Vault";
import { FinanceIntegrationIcon, KeyIcon, LockIcon, PlusIcon, SearchIcon, SettingsIcon, UserIcon, type IconComponent } from "@/components/icons";
import { PaneBody, PaneGroup, PaneHeader, paneRow, RowText, TwoPane } from "@/components/TwoPane";
import { SettingsPage, useSettingsSelection } from "@/components/settings/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { sharedVaultItemsQuery, vaultItemsQuery, vaultsQuery } from "@/lib/queries";
import { defineMessages, useT } from "@/i18n";
import { common } from "@agora/core/i18n";
import { ItemView } from "./ItemDialog";
import { ItemForm } from "./ItemForm";
import { ItemLogo, safeMessages, useItemSubtitle, useVaultName } from "./shared";
import { VaultSettings } from "./VaultSettings";

const messages = defineMessages({
  en: {
    title: "Vault",
    add: "Add",
    settings: "Vault settings",
    sharedGroup: "Shared by the organization",
    search: "Search the vault",
    filter: "Kinds of items",
    noMatch: "No item matches.",
    emptyVault: "Nothing in this vault yet.",
    emptyTitle: "Nothing in this vault yet",
    emptyText: "Add a login, a payment card or contact details: the bots you allow use them to act for you.",
    unreachable: "The vault is unreachable for now.",
  },
  fr: {
    title: "Coffre-fort",
    add: "Ajouter",
    settings: "Réglages du coffre",
    sharedGroup: "Partagés par l'organisation",
    search: "Rechercher dans le coffre",
    filter: "Types d'éléments",
    noMatch: "Aucun élément ne correspond.",
    emptyVault: "Rien dans ce coffre pour l'instant.",
    emptyTitle: "Rien dans ce coffre pour l'instant",
    emptyText: "Ajoute un identifiant, une carte de paiement ou des coordonnées : les bots que tu autorises s'en servent pour agir à ta place.",
    unreachable: "Le coffre est injoignable pour le moment.",
  },
});

type Filter = "all" | VaultItemKind;

const KIND_ICON: Record<VaultItemKind, IconComponent> = { login: KeyIcon, card: FinanceIntegrationIcon, contact: UserIcon };

/**
 * What `?open=` holds on this page: `item:<vault>:<item>` (`edit:` while edited), `new:<vault>:<kind>`,
 * `vault:<vault>` for its settings, `shared:<item>` for a colleague's shared item, and the technical
 * secrets' own ids (admin/Vault).
 */
const itemId = (vaultId: string, id: string) => `item:${vaultId}:${id}`;
const editId = (vaultId: string, id: string) => `edit:${vaultId}:${id}`;
const newId = (vaultId: string, kind: VaultItemKind) => `new:${vaultId}:${kind}`;
const vaultId = (id: string) => `vault:${id}`;
const sharedId = (id: string) => `shared:${id}`;

/**
 * Settings › Coffre-fort, Figma « Agora v3 · réglages » list pages: the person's vault and its items on
 * the left, then what colleagues shared with the organization (then, for admins, the technical secrets),
 * the selected one on the right.
 */
export function Safe() {
  const t = useT(messages);
  const s = useT(safeMessages);
  const c = useT(common);
  const ts = useT(technicalSecrets);
  const vaultName = useVaultName();
  const subtitle = useItemSubtitle();
  const isAdmin = useRouteContext({ from: "/app" }).user.role === "admin";
  const vaults = useQuery(vaultsQuery);
  const list = vaults.data ?? [];
  const items = useQueries({ queries: list.map((v) => vaultItemsQuery(v.id)) });
  const itemsOf = (i: number) => items[i]?.data ?? [];
  const sharedItems = useQuery(sharedVaultItemsQuery);
  const theirs = sharedItems.data ?? [];
  const all = [...list.flatMap((_, i) => itemsOf(i)), ...theirs];
  const firstItem = list.map((v, i) => itemsOf(i)[0] && itemId(v.id, itemsOf(i)[0]!.id)).find(Boolean);
  // `?open=`; the first item until another is picked.
  const { open, selected, select } = useSettingsSelection(firstItem);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const matches = (i: VaultItem) =>
    (filter === "all" || i.kind === filter) && (!q || [i.title, i.website ?? "", ...Object.values(i.fields)].some((x) => x.toLowerCase().includes(q)));
  const count = (f: Filter) => (f === "all" ? all.length : all.filter((i) => i.kind === f).length);

  const newMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="secondary" size="icon-sm" aria-label={t.add} title={t.add} />}>
        <PlusIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {list.map((v) => (
          <DropdownMenuGroup key={v.id}>
            {VAULT_ITEM_KINDS.map((kind) => {
              const Icon = KIND_ICON[kind];
              return (
                <DropdownMenuItem key={kind} onClick={() => select(newId(v.id, kind))}>
                  <Icon />
                  {s.newKind[kind]}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
        ))}
        {isAdmin && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => select(SECRET_NEW)}>
              <KeyIcon />
              {ts.newTitle}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const paneList = (
    <>
      <PaneHeader title={t.title} count={vaults.data ? all.length : undefined} action={newMenu} />
      <PaneBody>
        {vaults.isPending ? (
          <Loading />
        ) : vaults.isError ? (
          <div className="px-2">
            <LoadError error={vaults.error} text={t.unreachable} />
          </div>
        ) : (
          <>
            {all.length > 0 && (
              <div className="flex flex-col gap-2 px-1">
                <InputGroup>
                  <InputGroupAddon>
                    <SearchIcon />
                  </InputGroupAddon>
                  <InputGroupInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder={c.search} aria-label={t.search} />
                </InputGroup>
                <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
                  <TabsList aria-label={t.filter} className="max-w-full overflow-x-auto">
                    {(["all", ...VAULT_ITEM_KINDS] as Filter[]).map((f) => (
                      <TabsTrigger key={f} value={f}>
                        {s.tabs[f]}
                        <Badge variant="secondary">{count(f)}</Badge>
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
              </div>
            )}
            {list.map((v, i) => {
              const query = items[i];
              const shown = itemsOf(i)
                .filter(matches)
                .sort((a, b) => a.title.localeCompare(b.title));
              return (
                <PaneGroup key={v.id} label={vaultName(v)} count={query?.data ? shown.length : undefined}>
                  {query?.isPending ? (
                    <Loading />
                  ) : query?.isError ? (
                    <div className="px-2">
                      <LoadError error={query.error} text={t.unreachable} />
                    </div>
                  ) : !itemsOf(i).length ? (
                    // The personal vault's emptiness is said once, by the pane on the right.
                    i === 0 ? null : <p className="px-2 py-1 text-ui text-muted-foreground">{t.emptyVault}</p>
                  ) : !shown.length ? (
                    <p className="px-2 py-1 text-ui text-muted-foreground">{t.noMatch}</p>
                  ) : (
                    shown.map((item) => {
                      const id = itemId(v.id, item.id);
                      const active = selected === id || selected === editId(v.id, item.id);
                      return (
                        <button key={item.id} type="button" aria-current={active || undefined} className={paneRow(active)} onClick={() => select(id)}>
                          <ItemLogo item={item} className="size-6 rounded-md" />
                          <RowText title={item.title} preview={subtitle(item) || undefined} />
                        </button>
                      );
                    })
                  )}
                  <button type="button" aria-current={selected === vaultId(v.id) || undefined} className={paneRow(selected === vaultId(v.id), "text-muted-foreground")} onClick={() => select(vaultId(v.id))}>
                    <span className="flex size-6 shrink-0 items-center justify-center [&_svg]:size-4">
                      <SettingsIcon />
                    </span>
                    <span className="truncate">{t.settings}</span>
                  </button>
                </PaneGroup>
              );
            })}
            {theirs.length > 0 && (
              <PaneGroup label={t.sharedGroup} count={theirs.filter(matches).length}>
                {theirs.filter(matches).length === 0 ? (
                  <p className="px-2 py-1 text-ui text-muted-foreground">{t.noMatch}</p>
                ) : (
                  theirs
                    .filter(matches)
                    .sort((a, b) => a.title.localeCompare(b.title))
                    .map((item) => {
                      const id = sharedId(item.id);
                      return (
                        <button key={item.id} type="button" aria-current={selected === id || undefined} className={paneRow(selected === id)} onClick={() => select(id)}>
                          <ItemLogo item={item} className="size-6 rounded-md" />
                          <RowText title={item.title} preview={item.owner?.name} />
                        </button>
                      );
                    })
                )}
              </PaneGroup>
            )}
            {isAdmin && <TechnicalSecretsGroup selected={selected} onSelect={select} />}
          </>
        )}
      </PaneBody>
    </>
  );

  return (
    <TwoPane list={paneList} detailOpen={!!open} onBack={() => select(undefined)}>
      <SafeDetail key={selected ?? ""} id={selected} vaults={list} itemsOf={(id) => itemsOf(list.findIndex((v) => v.id === id))} shared={theirs} select={select} />
    </TwoPane>
  );
}

/** The right pane: an item (shown, edited, new), a colleague's shared item, the vault's settings, or a technical secret. */
function SafeDetail({
  id,
  vaults,
  itemsOf,
  shared,
  select,
}: {
  id: string | undefined;
  vaults: VaultSummary[];
  itemsOf: (vaultId: string) => VaultItem[];
  shared: VaultItem[];
  select: (id: string | undefined) => void;
}) {
  const t = useT(messages);
  const s = useT(safeMessages);
  if (!id) {
    // Nothing to show yet: the personal vault is empty, here is how to fill it.
    const first = vaults[0];
    if (!first || itemsOf(first.id).length) return null;
    return (
      <SettingsPage>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LockIcon />
            </EmptyMedia>
            <EmptyTitle>{t.emptyTitle}</EmptyTitle>
            <EmptyDescription>{t.emptyText}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" />}>{s.newItem}</DropdownMenuTrigger>
              <DropdownMenuContent align="center" className="w-52">
                {VAULT_ITEM_KINDS.map((kind) => {
                  const Icon = KIND_ICON[kind];
                  return (
                    <DropdownMenuItem key={kind} onClick={() => select(newId(first.id, kind))}>
                      <Icon />
                      {s.kinds[kind]}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </EmptyContent>
        </Empty>
      </SettingsPage>
    );
  }
  if (id.startsWith("secret:")) return <TechnicalSecretPane id={id} onSelect={select} />;

  const [kind, vault, rest] = id.split(":") as [string, string | undefined, string | undefined];
  if (kind === "shared") {
    const item = shared.find((i) => i.id === vault);
    return item ? <ItemView vaultId={item.vaultId} item={item} onEdit={() => {}} onRemoved={() => select(undefined)} /> : null;
  }
  if (kind === "vault") {
    const v = vaults.find((x) => x.id === vault);
    return v ? <VaultSettings vault={v} /> : null;
  }
  if (!vault || !rest || !vaults.some((v) => v.id === vault)) return null;
  if (kind === "new" && (VAULT_ITEM_KINDS as readonly string[]).includes(rest))
    return <ItemForm vaultId={vault} kind={rest as VaultItemKind} onDone={(saved) => select(itemId(vault, saved.id))} onCancel={() => select(undefined)} />;
  const item = itemsOf(vault).find((i) => i.id === rest);
  if (!item) return null;
  if (kind === "edit")
    return <ItemForm vaultId={vault} kind={item.kind} item={item} onDone={(saved) => select(itemId(vault, saved.id))} onCancel={() => select(itemId(vault, item.id))} />;
  return <ItemView vaultId={vault} item={item} onEdit={() => select(editId(vault, item.id))} onRemoved={() => select(undefined)} />;
}
