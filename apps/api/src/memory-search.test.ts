import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env } from "./env";
import { fold, wikiSearch } from "./memory";

// env is parsed once for the whole run: point the vault at a scratch folder, never the real one.
const vault = mkdtempSync(join(tmpdir(), "agora-wiki-search-"));
const realDir = env.WIKI_DIR;
env.WIKI_DIR = vault;
afterAll(() => {
  env.WIKI_DIR = realDir;
});

const page = (rel: string, text: string) => {
  mkdirSync(join(vault, rel, ".."), { recursive: true });
  writeFileSync(join(vault, `${rel}.md`), text);
};

page(
  "wiki/concepts/conditions-reglement",
  `---
title: Conditions de règlement des clients
summary: 30 jours fin de mois pour tous.
tags: [compta, facturation]
---
Décision prise avec [[theo-daguier]] : tous les clients sont facturés à 30 jours.

- Exception : [[maison-arlo|Maison Arlo]] reste à 45 jours.
`,
);
page(
  "wiki/entities/maison-arlo",
  `---
title: Maison Arlo
summary: Client e-do.
---
Refonte du site Maison Arlo, chef de projet [[lea]]. Maison Arlo a validé la maquette. Paiement : voir [[conditions-reglement]].
`,
);
page(
  "wiki/sessions/2026-09-23",
  `# Sessions — 2026-09-23

## [01h09] Maquettes home de la refonte

**Agent :** design
`,
);
page("raw/conversations/2026-09-22/compta", "Maison Arlo, Maison Arlo, Maison Arlo");

describe("wikiSearch", () => {
  test("finds a keyword in the text, most mentions first, never in the raw sources", async () => {
    const hits = await wikiSearch("arlo");
    expect(hits.map((h) => h.id)).toEqual(["wiki/entities/maison-arlo", "wiki/concepts/conditions-reglement"]);
  });

  test("the passage reads as text: links become their words, markdown marks go", async () => {
    const [hit] = await wikiSearch("exception");
    expect(hit!.id).toBe("wiki/concepts/conditions-reglement");
    expect(hit!.snippet).toContain("Exception : Maison Arlo reste à 45 jours.");
    expect(hit!.snippet).not.toContain("[[");
    expect(hit!.snippet).not.toContain("- Exception");
    expect(hit!.snippet.startsWith("… ")).toBe(true);
  });

  test("a link without its own words reads as the linked page's title", async () => {
    const [hit] = await wikiSearch("paiement");
    expect(hit!.snippet).toContain("voir Conditions de règlement des clients.");
  });

  test("a daily log's passage has neither its heading nor its time tags", async () => {
    const [hit] = await wikiSearch("maquettes");
    expect(hit!.snippet).toBe("Maquettes home de la refonte Agent : design");
  });

  test("ignores accents and case, and needs every word", async () => {
    expect((await wikiSearch("DECISION theo")).map((h) => h.id)).toEqual(["wiki/concepts/conditions-reglement"]);
    expect(await wikiSearch("arlo licorne")).toEqual([]);
  });

  test("a tag is a keyword too", async () => {
    expect((await wikiSearch("facturation")).map((h) => h.id)).toEqual(["wiki/concepts/conditions-reglement"]);
  });

  test("one letter is not a search", async () => {
    expect(await wikiSearch("a")).toEqual([]);
  });
});

describe("fold", () => {
  test("keeps one character for one, so an index in the folded text points into the original", () => {
    const text = "Équipe Ⅻ 👋 Œuvre";
    expect(fold(text)).toHaveLength(text.length);
    expect(fold("Équipe")).toBe("equipe");
  });
});
