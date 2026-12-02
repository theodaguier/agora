import { describe, expect, test } from "bun:test";
import { viewImage } from "./imessage-images";
import { MAX_IMESSAGE_TEXT } from "./imessage-text";
import { formAnswer, imessageParts, pickedOptions, questionText, saysNo, saysSkip, saysYes } from "./imessage-views";
import { parseReply } from "./onboarding";

const link = "https://agora.test/c/1";
const opts = { link, more: "La suite dans l'app :", locale: "fr" as const };
const texts = (parts: ReturnType<typeof imessageParts>) => parts.map((p) => (p.kind === "text" ? p.text : `[${p.kind}]`));

/** The reply as the bot runner stores it: text and data from parseReply. */
const reply = (raw: string) => {
  const r = parseReply(raw);
  return { text: r.text, data: { ...(r.views && { views: r.views }), ...(r.questions && { questions: r.questions }), ...(r.choices && { choices: r.choices }) } };
};

describe("imessageParts", () => {
  test("plain text alone, no link", () => {
    expect(texts(imessageParts("Hello **you**", null, opts))).toEqual(["Hello you"]);
    expect(imessageParts("  ", { turn: { id: "t" } }, opts)).toEqual([]);
  });

  test("a mail draft (prod, 2 Dec.): its fields, its body, then the bot's question with how to answer", () => {
    const r = reply(
      '```view\n{"type": "mail", "kind": "draft", "source": "gmail", "draft": {"to": "theo.daguier@icloud.com", "subject": "Bienvenue chez E-Do Studio 👋", "body": "Bonjour Théo,\\n\\nBienvenue dans l\'équipe !"}}\n```\n\nJe t\'envoie ça ?',
    );
    expect(texts(imessageParts(r.text, r.data, opts))).toEqual([
      "Brouillon de mail (Gmail)\nÀ : theo.daguier@icloud.com\nObjet : Bienvenue chez E-Do Studio 👋",
      "Bonjour Théo,\n\nBienvenue dans l'équipe !",
      "Je t'envoie ça ? Réponds « oui » pour l'envoyer, ou dis-moi quoi changer.",
    ]);
  });

  test("a chart, key figures and a table are drawn; the text comes first", () => {
    const views = [
      { type: "other", kind: "chart", chart: "bar", labels: ["a"], series: [{ name: "x", values: [1] }] },
      { type: "other", kind: "stats", stats: [{ label: "Résas", value: 2 }] },
      { type: "database", kind: "table", columns: ["a"], rows: [[1]] },
    ];
    expect(texts(imessageParts("Voici l'audit.", { views }, opts))).toEqual(["Voici l'audit.", "[image]", "[image]", "[image]"]);
  });

  test("a table cut in the image brings the app's link", () => {
    const rows = Array.from({ length: 20 }, (_, i) => [i]);
    expect(texts(imessageParts("", { views: [{ type: "database", kind: "table", columns: ["n"], rows }] }, opts))).toEqual(["[image]", `${opts.more} ${link}`]);
  });

  test("a list is written out, past 10 items the rest is in the app", () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ from: `P${i}`, subject: `S${i}` }));
    const [list, more] = texts(imessageParts("", { views: [{ type: "mail", kind: "list", title: "Boîte", items }] }, opts));
    expect(list).toStartWith("Boîte\n• P0 — S0\n• P1 — S1");
    expect(list).toEndWith("… et 2 autres");
    expect(more).toBe(`${opts.more} ${link}`);
  });

  test("places get an Apple Maps link", () => {
    const [text] = texts(imessageParts("", { views: [{ type: "other", kind: "place", places: [{ name: "Le Comptoir", address: "9 carrefour de l'Odéon", lat: 48.85, lng: 2.33 }] }] }, opts));
    expect(text).toBe("Le Comptoir\n9 carrefour de l'Odéon\nhttps://maps.apple.com/?q=Le+Comptoir&ll=48.85%2C2.33");
  });

  test("images and videos the bot sent travel, any other file is in the app", () => {
    const attachments = [
      { id: "a", name: "rendu.png", mime: "image/png", size: 10 },
      { id: "b", name: "motion.mp4", mime: "video/mp4", size: 10 },
      { id: "c", name: "page.html", mime: "text/html", size: 10 },
    ];
    expect(imessageParts("Voilà.", { attachments }, opts)).toEqual([
      { kind: "text", text: "Voilà." },
      { kind: "file", id: "a", name: "rendu.png", mime: "image/png" },
      { kind: "file", id: "b", name: "motion.mp4", mime: "video/mp4" },
      { kind: "text", text: `${opts.more} ${link}` },
    ]);
  });

  test("a form asks its first question last; app-only data brings the link", () => {
    const r = reply('Restent 2 décisions.\n\n```questions\n{"questions": [{"label": "Staging", "options": [{"label": "Éteindre", "description": "Réallumé pour les PR à risque"}, {"label": "Laisser allumé"}]}, {"label": "Note", "type": "text", "required": false}]}\n```');
    expect(texts(imessageParts(r.text, r.data, opts))).toEqual(["Restent 2 décisions.", "Question 1 sur 2 : Staging\n\n1. Éteindre\nRéallumé pour les PR à risque\n\n2. Laisser allumé"]);
    expect(texts(imessageParts("Hi", { codeSessions: [{ id: "s" }] }, opts))).toEqual(["Hi", `${opts.more} ${link}`]);
  });

  test("a long text is cut, the rest in the app", () => {
    const [text, more] = texts(imessageParts("a".repeat(MAX_IMESSAGE_TEXT + 50), null, opts));
    expect(text).toHaveLength(MAX_IMESSAGE_TEXT + 1);
    expect(more).toBe(`${opts.more} ${link}`);
  });
});

describe("answers", () => {
  const options = [{ label: "Éteindre" }, { label: "Laisser allumé" }, { label: "Liste d'abord" }];

  test("numbers or a label pick options", () => {
    expect(pickedOptions("2", options, false)).toEqual(["Laisser allumé"]);
    expect(pickedOptions(" 3. ", options, false)).toEqual(["Liste d'abord"]);
    expect(pickedOptions("1, 3", options, true)).toEqual(["Éteindre", "Liste d'abord"]);
    expect(pickedOptions("1 et 2", options, true)).toEqual(["Éteindre", "Laisser allumé"]);
    expect(pickedOptions("eteindre", options, false)).toEqual(["Éteindre"]);
  });

  test("anything else is a free answer", () => {
    expect(pickedOptions("1, 3", options, false)).toBeNull();
    expect(pickedOptions("4", options, false)).toBeNull();
    expect(pickedOptions("plutôt demain", options, false)).toBeNull();
  });

  test("yes, no, skip: the whole reply, nothing else", () => {
    for (const yes of ["oui", "Oui !", "ok vas-y", "envoie-le 👍", "OK", "c'est bon"]) expect(saysYes(yes)).toBe(true);
    for (const other of ["oui mais change l'objet", "non", "plus court"]) expect(saysYes(other)).toBe(false);
    expect(saysNo("Non.")).toBe(true);
    expect(saysNo("non, plus court")).toBe(false);
    expect(saysSkip("passer")).toBe(true);
  });

  test("a form's answers go back as the app's form sends them", () => {
    const form = { questions: [{ label: "Staging", type: "single" as const, options, required: true }, { label: "Note", type: "text" as const, options: [], required: false }] };
    expect(formAnswer(form, [["Éteindre"], []])).toBe("**Staging**\nÉteindre");
    expect(questionText(form, 1, "fr")).toBe("Question 2 sur 2 : Note\n\n« passer » pour la laisser vide.");
  });
});

describe("viewImage", () => {
  test("a chart is drawn as a PNG", async () => {
    const png = await viewImage({ type: "other", kind: "chart", chart: "bar", title: "Rebond", labels: ["Post-production", "Galerie"], series: [{ name: "Rebond", values: [100, 25] }], unit: "%" }, "fr");
    expect([...png!.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });
});
