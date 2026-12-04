import { formatOf, formatRatio, manifestFileFor, parseManifest, templateNote, timecode, videoRefNote } from "@agora/core";
import { describe, expect, test } from "bun:test";

describe("video manifests", () => {
  test("a manifest is kept to what the editor reads, invalid spans dropped", () => {
    const m = parseManifest({
      id: "etouch-access",
      title: "Accéder à votre espace",
      version: 2,
      format: "16:9",
      fps: 60,
      scenes: [
        { name: "Ouverture", start: 0, end: 3.3 },
        { name: "Broken", start: 5, end: 4 },
        { name: "", start: 1, end: 2 },
      ],
      texts: [{ start: 3.3, end: 8, text: "Votre studio vous invite par e-mail" }],
      variables: [{ key: "lang", label: "Langue", value: "Français" }, { key: "x" }],
      extra: "ignored",
    });
    expect(m?.scenes).toEqual([{ name: "Ouverture", start: 0, end: 3.3 }]);
    expect(m?.texts?.[0]?.text).toBe("Votre studio vous invite par e-mail");
    expect(m?.variables).toEqual([{ key: "lang", label: "Langue", value: "Français" }]);
    expect(m?.version).toBe(2);
    expect(m && "extra" in m).toBe(false);
  });

  test("without an id it isn't a manifest", () => {
    expect(parseManifest({ title: "x" })).toBeNull();
    expect(parseManifest("nope")).toBeNull();
  });

  test("the manifest of a video is the file of the same name", () => {
    const files = [
      { id: "1", name: "acces.mp4" },
      { id: "2", name: "acces.video.json" },
      { id: "3", name: "other.video.json" },
    ];
    expect(manifestFileFor({ name: "acces.mp4" }, files)?.id).toBe("2");
    expect(manifestFileFor({ name: "missing.mp4" }, files)).toBeUndefined();
  });
});

describe("timecodes and formats", () => {
  test("minutes, seconds and frames at 60 fps", () => {
    expect(timecode(33.3)).toBe("00:33:18");
    expect(timecode(0)).toBe("00:00:00");
    expect(timecode(55)).toBe("00:55:00");
    expect(timecode(3725.5, 30)).toBe("01:02:05:15");
  });

  test("ratios as people write them", () => {
    expect(formatOf(1920, 1080)).toBe("16:9");
    expect(formatOf(1080, 1920)).toBe("9:16");
    expect(formatOf(1080, 1350)).toBe("4:5");
    expect(formatOf(1000, 300)).toBe("1000x300");
    expect(formatRatio("9:16")).toBeCloseTo(0.5625);
    expect(formatRatio("1080x1350")).toBeCloseTo(0.8);
  });
});

describe("notes for the bot", () => {
  const manifest = parseManifest({ id: "a", title: "Accès", version: 1, scenes: [{ name: "Connexion", start: 22.1, end: 31 }, { name: "Mot de passe oublié", start: 31, end: 47.4 }], source: "/work/etouch-videos" });

  test("a moment names the range, the zone, the format and the scenes it touches", () => {
    const note = videoRefNote({ attachmentId: "x", name: "acces.mp4", start: 31, end: 36, zone: { x: 0.1, y: 0, w: 0.5, h: 0.6 }, format: "9:16" }, { manifest });
    expect(note).toContain("from 00:31:00 to 00:36:00");
    expect(note).toContain("x 10% to 60%");
    expect(note).toContain("9:16");
    expect(note).toContain("Mot de passe oublié");
    expect(note).not.toContain("Connexion");
    expect(note).toContain("/work/etouch-videos");
  });

  test("a request about the whole video names no moment", () => {
    const note = videoRefNote({ attachmentId: "x", name: "acces.mp4", start: 0, whole: true }, { manifest });
    expect(note).toContain("about the whole video");
    expect(note).not.toContain("Scene(s)");
  });

  test("a template lists what changes and what stays", () => {
    const note = templateNote({
      name: "Tutoriel etouch",
      manifest,
      sourceName: "acces.mp4",
      variables: [
        { key: "lang", label: "Langue", value: "Français", variable: true },
        { key: "font", label: "Typographie", value: "Geist", variable: false },
      ],
    });
    expect(note).toContain("Langue = « Français »");
    expect(note).toContain("Keep as they are: Typographie");
    expect(note).toContain("/work/etouch-videos");
  });
});
