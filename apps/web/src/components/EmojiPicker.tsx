import { useQuery } from "@tanstack/react-query";
import { useRef, useState, type KeyboardEvent } from "react";
import { SearchIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { defineMessages, useLocale, useT } from "@/i18n";
import { cn } from "@/lib/utils";

const messages = defineMessages({
  en: {
    search: "Search an emoji",
    noMatch: "No emoji matches.",
    unavailable: "The emojis couldn't be loaded.",
    groups: {
      0: "Smileys and emotions",
      1: "People and body",
      3: "Animals and nature",
      4: "Food and drink",
      5: "Travel and places",
      6: "Activities",
      7: "Objects",
      8: "Symbols",
      9: "Flags",
    } as Record<number, string>,
  },
  fr: {
    search: "Rechercher un emoji",
    noMatch: "Aucun emoji ne correspond.",
    unavailable: "Les emojis n'ont pas pu être chargés.",
    groups: {
      0: "Smileys et émotions",
      1: "Personnes et corps",
      3: "Animaux et nature",
      4: "Nourriture et boissons",
      5: "Voyages et lieux",
      6: "Activités",
      7: "Objets",
      8: "Symboles",
      9: "Drapeaux",
    } as Record<number, string>,
  },
});

/** Unicode's groups, in its order; « component » (skin tones, hair) is left out: those aren't emojis on their own. */
const GROUPS = [0, 1, 3, 4, 5, 6, 7, 8, 9];

type Emoji = { unicode: string; label: string; search: string };
type Section = { group: number; emojis: Emoji[] };

const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * The whole Unicode set with its names and keywords in the reader's language (emojibase, bundled: no CDN
 * under the CSP), loaded the first time a picker opens, in a chunk of its own.
 */
function emojiQuery(locale: string) {
  return {
    queryKey: ["emoji-data", locale],
    queryFn: async (): Promise<Section[]> => {
      const { default: data } = await (locale === "fr" ? import("emojibase-data/fr/compact.json") : import("emojibase-data/en/compact.json"));
      const byGroup = new Map<number, (Emoji & { order: number })[]>(GROUPS.map((g) => [g, []]));
      for (const e of data) {
        const list = e.group === undefined ? undefined : byGroup.get(e.group);
        if (!list) continue;
        list.push({ unicode: e.unicode, label: e.label, order: e.order ?? 0, search: fold([e.label, ...(e.tags ?? [])].join(" ")) });
      }
      return GROUPS.map((group) => ({ group, emojis: byGroup.get(group)!.sort((a, b) => a.order - b.order) }));
    },
    staleTime: Infinity,
    gcTime: Infinity,
  };
}

/**
 * An emoji picker: a search on names and keywords, the groups as tabs (each its first emoji), the
 * whole set in a scrolling grid under the groups' names. Works inside a menu: typing stays in the field.
 */
export function EmojiPicker({ onPick, autoFocus, className }: { onPick: (emoji: string) => void; autoFocus?: boolean; className?: string }) {
  const t = useT(messages);
  const locale = useLocale();
  const { data, isPending, isError } = useQuery(emojiQuery(locale));
  const [q, setQ] = useState("");
  const [active, setActive] = useState(GROUPS[0]!);
  const scroller = useRef<HTMLDivElement>(null);
  const words = fold(q).split(/\s+/).filter(Boolean);
  const matches = words.length && data ? data.flatMap((s) => s.emojis.filter((e) => words.every((w) => e.search.includes(w)))) : null;

  // The tab follows the group in view.
  const onScroll = () => {
    const el = scroller.current;
    if (!el || matches) return;
    let current = GROUPS[0]!;
    // Sections are measured from the scroller (their offset parent: it is positioned).
    for (const h of el.querySelectorAll<HTMLElement>("[data-group]")) if (h.offsetTop <= el.scrollTop + 1) current = Number(h.dataset.group);
    if (current !== active) setActive(current);
  };
  const jump = (group: number) => {
    const el = scroller.current;
    const h = el?.querySelector<HTMLElement>(`[data-group="${group}"]`);
    if (el && h) el.scrollTop = h.offsetTop;
    setActive(group);
  };
  // In a menu, letters would move the highlight between its items: the field keeps them (Escape still closes).
  const keepKeys = (e: KeyboardEvent) => {
    if (e.key !== "Escape") e.stopPropagation();
  };
  const grid = (emojis: Emoji[]) => (
    <div className="grid grid-cols-8 gap-0.5">
      {emojis.map((e) => (
        <button
          key={e.unicode}
          type="button"
          title={e.label}
          aria-label={e.label}
          onClick={() => onPick(e.unicode)}
          className="grid size-8 place-items-center rounded-md text-xl leading-none outline-none hover:bg-accent focus-visible:bg-accent"
        >
          {e.unicode}
        </button>
      ))}
    </div>
  );

  return (
    <div className={cn("flex w-76 flex-col gap-2", className)}>
      <InputGroup>
        <InputGroupInput autoFocus={autoFocus} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={keepKeys} placeholder={t.search} aria-label={t.search} />
        <InputGroupAddon>
          <SearchIcon />
        </InputGroupAddon>
      </InputGroup>
      {data && !matches && (
        <div className="flex justify-between">
          {data.map((s) => (
            <Button
              key={s.group}
              variant={s.group === active ? "secondary" : "ghost"}
              size="icon-sm"
              title={t.groups[s.group]}
              aria-label={t.groups[s.group]}
              aria-pressed={s.group === active}
              onClick={() => jump(s.group)}
            >
              <span className="text-base leading-none">{s.emojis[0]?.unicode}</span>
            </Button>
          ))}
        </div>
      )}
      <div ref={scroller} onScroll={onScroll} className="relative h-72 overflow-y-auto">
        {isPending ? (
          <div className="grid h-full place-items-center">
            <Spinner />
          </div>
        ) : isError || !data ? (
          <p className="p-2 text-ui text-muted-foreground">{t.unavailable}</p>
        ) : matches ? (
          matches.length ? (
            grid(matches)
          ) : (
            <p className="p-2 text-ui text-muted-foreground">{t.noMatch}</p>
          )
        ) : (
          data.map((s) => (
            <section key={s.group} data-group={s.group} aria-label={t.groups[s.group]}>
              <h4 className="sticky top-0 z-10 bg-popover px-1 py-1.5 text-xs font-medium text-muted-foreground">
                {t.groups[s.group]}
              </h4>
              {grid(s.emojis)}
            </section>
          ))
        )}
      </div>
    </div>
  );
}
