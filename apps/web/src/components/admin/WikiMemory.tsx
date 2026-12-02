import { useQuery } from "@tanstack/react-query";
import { BrainIcon, ChevronDownIcon, CloseIcon, SearchIcon } from "@/components/icons";
import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { Streamdown } from "streamdown";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PaneHeader } from "@/components/TwoPane";
import { useIsMobile } from "@/hooks/use-mobile";
import { api } from "@/lib/api";
import { dateFormat } from "@/lib/intl";
import { adminAgentsQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { MemoryGraph } from "./MemoryGraph";
import { type WikiEdge, type WikiNode, type WikiNodeType } from "@/lib/wiki-graph";
import { defineMessages, intlLocale, useT } from "@/i18n";
import { LoadError, LoadFailed } from "./ui";

/** Only what the graph needs: it refreshes faster while the curator runs. */
type CuratorStatus = { running: boolean };
type Graph = { nodes: WikiNode[]; edges: WikiEdge[]; status: CuratorStatus };
type Page = { id: string; meta: Record<string, string | string[]>; body: string };
type Hit = { id: string; snippet: string };

/** Legend order. */
const LEGEND: WikiNodeType[] = ["agent", "entity", "concept", "comparison", "query", "session", "raw", "ghost"];

const messages = defineMessages<{
  legend: Record<WikiNodeType, string>;
  title: string;
  empty: string;
  emptyHint: string;
  searchLabel: string;
  searchPlaceholder: string;
  pages: string;
  inText: string;
  noResult: string;
  meta: (date?: string, authors?: string) => string;
  closePage: string;
  ghost: string;
  agent: string;
  shown: string;
  allPages: string;
  someTypes: (n: number) => string;
  loading: string;
}>({
  en: {
    legend: {
      agent: "Agents",
      entity: "Entities",
      concept: "Concepts",
      comparison: "Comparisons",
      query: "Questions",
      session: "Daily logs",
      raw: "Raw sources",
      ghost: "Links without a page",
    },
    title: "Memory",
    empty: "Memory is still empty.",
    emptyHint: "It fills up with every conversation with an agent. Pages will show up here after the first compilation.",
    searchLabel: "Search pages and keywords",
    searchPlaceholder: "Search a page",
    pages: "Pages",
    inText: "In the text",
    noResult: "Nothing found.",
    meta: (date, authors) => [date && `Updated ${date}`, authors && `${date ? "by" : "Written by"} ${authors}`].filter(Boolean).join(" "),
    closePage: "Close page",
    ghost: "This page is referenced but doesn't exist yet. The curator will create it when the topic comes up again.",
    agent: "The pages and conversations linked to this agent.",
    shown: "Pages shown",
    allPages: "All pages",
    someTypes: (n) => (n === 1 ? "1 kind" : `${n} kinds`),
    loading: "Loading memory",
  },
  fr: {
    legend: {
      agent: "Agents",
      entity: "Entités",
      concept: "Concepts",
      comparison: "Comparaisons",
      query: "Questions",
      session: "Journaux du jour",
      raw: "Sources brutes",
      ghost: "Liens sans page",
    },
    title: "Mémoire",
    empty: "La mémoire est encore vide.",
    emptyHint: "Elle se remplit à chaque conversation avec un agent. Les pages apparaîtront ici après la première compilation.",
    searchLabel: "Chercher une page ou un mot-clé",
    searchPlaceholder: "Chercher une page",
    pages: "Pages",
    inText: "Dans le contenu",
    noResult: "Aucun résultat.",
    meta: (date, authors) => [date && `Mis à jour le ${date}`, authors && `${date ? "par" : "Écrit par"} ${authors}`].filter(Boolean).join(" "),
    closePage: "Fermer la page",
    ghost: "Cette page est citée mais n'existe pas encore. Le curateur la créera quand le sujet reviendra.",
    agent: "Les pages et conversations reliées à cet agent.",
    shown: "Pages affichées",
    allPages: "Toutes les pages",
    someTypes: (n) => `${n} type${n > 1 ? "s" : ""}`,
    loading: "Chargement de la mémoire",
  },
});

// Stable empties while the graph loads, so the memos below don't recompute every render.
const noNodes: WikiNode[] = [];
const noEdges: WikiEdge[] = [];
const noHits: Hit[] = [];

/** A vault date (2026-09-22) as people say it: « 22 septembre », the year only when it isn't this one. */
function dayOf(value: string) {
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  const year = date.getFullYear() !== new Date().getFullYear();
  return dateFormat({ day: "numeric", month: "long", ...(year && { year: "numeric" }) }).format(date);
}

/** Lower case without accents, one character for one (the API's `fold`): an index found in it points into the original. */
const fold = (text: string) =>
  [...text]
    .map((c) => {
      const plain = c.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
      return plain.length === c.length ? plain : c;
    })
    .join("");

/** The searched words stand out in a title or a passage. */
function Marked({ text, words }: { text: string; words: string[] }) {
  const folded = fold(text);
  const on = new Array<boolean>(text.length).fill(false);
  for (const w of words) for (let i = folded.indexOf(w); i >= 0; i = folded.indexOf(w, i + 1)) on.fill(true, i, i + w.length);
  const parts: { text: string; on: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = parts.at(-1);
    if (last && last.on === on[i]) last.text += text[i];
    else parts.push({ text: text[i]!, on: on[i]! });
  }
  return parts.map((p, i) =>
    p.on ? (
      <span key={i} className="font-medium text-foreground">
        {p.text}
      </span>
    ) : (
      p.text
    ),
  );
}

/** Waits for the typing to settle before searching the pages' text. */
function useSettled(value: string, ms = 200) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}

/**
 * Memory (the second brain): the agents' shared wiki as one graph filling the pane, under the list
 * header every v3 page has. A page opens in a pane docked on the right; the search finds pages by
 * their title or tags, and keywords in their text.
 */
export function WikiMemory() {
  const t = useT(messages);
  const mobile = useIsMobile();
  const graph = useQuery({
    queryKey: ["wiki", "graph"],
    queryFn: () => api<Graph>("/admin/wiki/graph"),
    // During a compilation, the graph fills in live.
    refetchInterval: (q) => (q.state.data?.status.running ? 4000 : 30_000),
  });

  const [hidden, setHidden] = useState<Set<WikiNodeType>>(() => new Set<WikiNodeType>(["raw"]));
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  // A profile's slug (bot-76a4ae2e) is shown as its bot's name, a daily log's date as a day.
  const { data: agents } = useQuery(adminAgentsQuery);
  const nodes = useMemo(() => {
    const raw = graph.data?.nodes ?? noNodes;
    const names = new Map((agents ?? []).map((a) => [a.hermesProfile, a.name]));
    return (
      raw
        // A bot deleted since (its slug, no bot behind it) is no longer a page anyone can open.
        .filter((n) => !(names.size && n.type === "agent" && !names.has(n.label) && /^bot-[0-9a-f]+$/.test(n.label)))
        .map((n) =>
          names.has(n.label) ? { ...n, label: names.get(n.label)! } : n.type === "session" && /^\d{4}-\d{2}-\d{2}$/.test(n.label) ? { ...n, label: dayOf(n.label) } : n,
        )
    );
  }, [graph.data, agents]);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const edges = graph.data?.edges ?? noEdges;
  const counts = useMemo(() => {
    const c = {} as Record<WikiNodeType, number>;
    for (const n of nodes) c[n.type] = (c[n.type] ?? 0) + 1;
    return c;
  }, [nodes]);
  const present = LEGEND.filter((type) => counts[type]);
  const shownTypes = present.filter((type) => !hidden.has(type));
  const shownCount = nodes.filter((n) => !hidden.has(n.type)).length;

  // Search: pages by their title or tags at once, keywords in their text once the typing settles.
  const words = useMemo(() => fold(query).split(/\s+/).filter(Boolean), [query]);
  const settled = useSettled(query.trim());
  const text = useQuery({
    queryKey: ["wiki", "search", settled],
    queryFn: () => api<Hit[]>(`/admin/wiki/search?q=${encodeURIComponent(settled)}`),
    enabled: settled.length >= 2,
    placeholderData: (previous) => previous,
  });
  const pageHits = useMemo(() => {
    if (!words.length) return noNodes;
    return nodes
      .filter((n) => {
        const hay = fold([n.label, ...(n.tags ?? [])].join(" "));
        return words.every((w) => hay.includes(w));
      })
      .slice(0, 8);
  }, [nodes, words]);
  const textHits = useMemo(() => {
    if (!words.length || settled.length < 2) return noHits;
    const shown = new Set(pageHits.map((n) => n.id));
    return (text.data ?? noHits).filter((h) => byId.has(h.id) && !shown.has(h.id));
  }, [text.data, pageHits, byId, words, settled]);
  const results = useMemo(() => [...pageHits.map((n) => n.id), ...textHits.map((h) => h.id)], [pageHits, textHits]);
  const highlight = useMemo(() => (words.length ? new Set(results) : null), [words, results]);
  useEffect(() => setActive(0), [query]);

  const toggle = (type: WikiNodeType) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });

  const select = (id: string | null) => {
    if (id) {
      const node = byId.get(id);
      if (node && hidden.has(node.type)) toggle(node.type);
    }
    setSelected(id);
  };

  const choose = (id: string) => {
    select(id);
    setQuery("");
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (results.length) setActive((i) => (i + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length);
    } else if (e.key === "Enter" && results[active]) {
      e.preventDefault();
      choose(results[active]!);
    } else if (e.key === "Escape") setQuery("");
  };

  const open = words.length > 0;
  const searching = settled !== query.trim() || (settled.length >= 2 && text.isFetching);
  const row = (id: string, i: number, snippet?: string) => {
    const node = byId.get(id)!;
    return (
      <button
        key={id}
        type="button"
        role="option"
        aria-selected={i === active}
        onMouseEnter={() => setActive(i)}
        onClick={() => choose(id)}
        className={cn("flex w-full min-w-0 flex-col gap-0.5 rounded-md px-2 py-1.5 text-left outline-none", i === active && "bg-accent")}
      >
        <span className="w-full min-w-0 truncate text-ui">
          <Marked text={node.label} words={words} />
        </span>
        {snippet && (
          <span className="line-clamp-2 text-xs text-muted-foreground">
            <Marked text={snippet} words={words} />
          </span>
        )}
      </button>
    );
  };

  const search = (
    <div className={cn("relative", mobile ? "w-40" : "w-60")}>
      <InputGroup className="h-8 text-ui">
        <InputGroupAddon>
          <SearchIcon />
        </InputGroupAddon>
        <InputGroupInput
          aria-label={t.searchLabel}
          role="combobox"
          aria-expanded={open}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKey}
          placeholder={t.searchPlaceholder}
        />
      </InputGroup>
      <Popover open={open} onOpenChange={(next) => !next && setQuery("")}>
        <PopoverTrigger nativeButton={false} tabIndex={-1} render={<div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0" />} />
        <PopoverContent align="end" sideOffset={6} initialFocus={false} finalFocus={false} className="w-95 p-1">
          <div role="listbox" aria-label={t.searchLabel} className="flex max-h-112 flex-col gap-px overflow-y-auto">
            {pageHits.length > 0 && <p className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">{t.pages}</p>}
            {pageHits.map((n, i) => row(n.id, i))}
            {(textHits.length > 0 || searching) && (
              <p className="flex items-center gap-2 px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                {t.inText}
                {searching && <Spinner className="size-3" />}
              </p>
            )}
            {textHits.map((h, i) => row(h.id, pageHits.length + i, h.snippet))}
            {!results.length && !searching && <p className="px-2 py-2 text-xs text-muted-foreground">{t.noResult}</p>}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );

  const types = (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" aria-label={t.shown} />}>
        {shownTypes.length === present.filter((type) => type !== "raw").length && !shownTypes.includes("raw")
          ? t.allPages
          : shownTypes.length === 1
            ? t.legend[shownTypes[0]!]
            : t.someTypes(shownTypes.length)}
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {present.map((type) => (
          <DropdownMenuCheckboxItem key={type} checked={!hidden.has(type)} onCheckedChange={() => toggle(type)} closeOnClick={false}>
            {t.legend[type]}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <PaneHeader
        title={t.title}
        count={graph.data && nodes.length ? shownCount : undefined}
        action={
          graph.data &&
          nodes.length > 0 && (
            <div className="flex items-center gap-2">
              {search}
              {!mobile && types}
            </div>
          )
        }
      />
      <div className="relative flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          {graph.isPending && <GraphLoading />}
          {!graph.data && graph.isError && <LoadFailed error={graph.error} onRetry={() => void graph.refetch()} />}
          {graph.data &&
            (nodes.length ? (
              <MemoryGraph nodes={nodes} edges={edges} hidden={hidden} selected={selected} highlight={highlight} onSelect={select} />
            ) : (
              <Empty className="h-full">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <BrainIcon />
                  </EmptyMedia>
                  <EmptyTitle>{t.empty}</EmptyTitle>
                  <EmptyDescription>{t.emptyHint}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ))}
        </div>
        {graph.data && selected && (
          <PagePane
            key={selected}
            id={selected}
            node={byId.get(selected)}
            nodes={nodes}
            overlay={mobile}
            onSelect={select}
            onClose={() => setSelected(null)}
          />
        )}
      </div>
    </section>
  );
}

/** The graph on its way: nothing for a quick answer, then a spinner where the graph will be (not list rows). */
function GraphLoading() {
  const t = useT(messages);
  const [late, setLate] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setLate(true), 300);
    return () => clearTimeout(id);
  }, []);
  return (
    <div role="status" aria-label={t.loading} className="flex h-full flex-col items-center justify-center gap-2.5 pb-10 text-ui text-muted-foreground">
      {late && (
        <>
          <Spinner />
          {t.loading}
        </>
      )}
    </div>
  );
}

/** Obsidian [[links]] become clickable internal links. */
function withLinks(body: string, nodes: WikiNode[]) {
  const bySlug = new Map(nodes.map((n) => [n.id.split("/").at(-1)!, n.id]));
  const ids = new Set(nodes.map((n) => n.id));
  const labels = new Map(nodes.map((n) => [n.id, n.label]));
  return body.replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g, (_, target: string, alias?: string) => {
    const clean = target.trim().replace(/\.md$/, "");
    const id = ids.has(clean) ? clean : ids.has(`wiki/${clean}`) ? `wiki/${clean}` : bySlug.get(clean.split("/").at(-1)!);
    const label = alias?.trim() || (id && labels.get(id)) || clean.split("/").at(-1);
    return id ? `[${label}](#wiki=${encodeURIComponent(id)})` : `*${label}*`;
  });
}

/** The page, docked right of the graph (over it on a phone): its title, when and by whom, its text. */
function PagePane(props: {
  id: string;
  node?: WikiNode;
  nodes: WikiNode[];
  overlay: boolean;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const t = useT(messages);
  const readable = /^(wiki|raw)\//.test(props.id);
  const page = useQuery({
    queryKey: ["wiki", "page", props.id],
    queryFn: () => api<Page>(`/admin/wiki/page?id=${encodeURIComponent(props.id)}`),
    enabled: readable,
  });

  const meta = page.data?.meta ?? {};
  // The node's name is known before the page loads: the title shows at once, only the text waits.
  const title = props.node?.label || (typeof meta.title === "string" && meta.title) || props.id;
  const type = props.node?.type ?? "concept";
  const updated = typeof meta.updated === "string" ? dayOf(meta.updated) : undefined;
  // The agents who wrote it, by their names (the vault knows them by their profile).
  const authors = useMemo(() => {
    const names = (Array.isArray(meta.authors) ? meta.authors : []).map((a) => props.nodes.find((n) => n.id === `agent:${a}`)?.label ?? a);
    return names.length ? new Intl.ListFormat(intlLocale(), { type: "conjunction" }).format(names) : undefined;
  }, [meta.authors, props.nodes]);
  const line = t.meta(updated, authors);
  const loading = readable && page.isPending;

  return (
    <aside
      aria-label={title}
      className={cn("flex min-h-0 w-100 shrink-0 flex-col border-l bg-background", props.overlay && "absolute inset-0 z-10 w-auto border-l-0")}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 pt-1 pb-6">
        <header className="flex flex-col gap-1.5">
          <div className="flex h-8 items-center justify-end">
            <Button variant="ghost" size="icon-sm" aria-label={t.closePage} onClick={props.onClose} className="-mr-2 text-muted-foreground">
              <CloseIcon />
            </Button>
          </div>
          <h2 className="text-xl font-semibold text-balance">{title}</h2>
          {loading ? <Skeleton className="my-1 h-2.5 w-44" /> : line && <p className="text-ui text-muted-foreground">{line}</p>}
        </header>

        {type === "ghost" && <p className="text-sm text-muted-foreground">{t.ghost}</p>}
        {type === "agent" && <p className="text-sm text-muted-foreground">{t.agent}</p>}
        {loading && (
          <div role="status" className="flex flex-col gap-3.5 pt-1">
            {["w-full", "w-11/12", "w-full", "w-2/3"].map((w, i) => (
              <Skeleton key={i} className={cn("h-2.5", w)} />
            ))}
          </div>
        )}
        {page.isError && <LoadError error={page.error} />}
        {page.data && (
          <div
            className={cn(
              "text-sm leading-relaxed [&_a]:underline [&_a]:underline-offset-4",
              "[&_h1]:mb-2 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:mt-4 [&_h2]:mb-1.5 [&_h2]:text-sm [&_h2]:font-semibold",
              "[&_li]:my-1 [&_li_p]:my-0 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-5",
            )}
          >
            <Streamdown
              shikiTheme={["github-dark", "github-dark"]}
              components={{
                a: ({ href, children }) =>
                  href?.startsWith("#wiki=") ? (
                    <a
                      href={href}
                      onClick={(e) => {
                        e.preventDefault();
                        try {
                          props.onSelect(decodeURIComponent(href.slice(6)));
                        } catch {
                          // A malformed %-escape in the link: nothing to open.
                        }
                      }}
                    >
                      {children}
                    </a>
                  ) : (
                    <a href={href} target="_blank" rel="noreferrer">
                      {children}
                    </a>
                  ),
              }}
            >
              {/* The pane already has the title: a page's own heading on its first line would say it twice. */}
              {withLinks(page.data.body.replace(/^#\s[^\n]*\n+/, ""), props.nodes)}
            </Streamdown>
          </div>
        )}

      </div>
    </aside>
  );
}
