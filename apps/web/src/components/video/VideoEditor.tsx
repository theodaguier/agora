import { formatRatio, shortClock, timecode, VIDEO_FORMATS, type VideoRef, type VideoZone } from "@agora/core";
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from "react";
import { CheckIcon, ChevronDownIcon, ChevronLeftIcon, MaximizeIcon, PauseIcon, PlayIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { defineMessages, useT } from "@/i18n";
import { attachmentUrl, type Message } from "@/lib/api";
import { captureFrame, itemFormat, posterOf, useFrames, useShots, useVideoItems, videoFamily, type VideoItem } from "@/lib/video";
import { cn } from "@/lib/utils";
import { CreateTemplateDialog } from "./VideoTemplates";

const strings = defineMessages({
  en: {
    close: "Close the editor",
    version: (n: number) => `Version ${n}`,
    imported: "Imported video",
    all: "All",
    addFormat: "+ Format",
    customHint: (w: number, h: number) => `${w} × ${h}`,
    usage: { "9:16": "Reels, TikTok, Stories", "1:1": "Square posts", "4:5": "Instagram feed", "16:9": "Site, YouTube" } as Record<string, string>,
    formatName: { "9:16": "Vertical 9:16", "1:1": "Square 1:1", "4:5": "Portrait 4:5", "16:9": "Landscape 16:9" } as Record<string, string>,
    makeTemplate: "Create a template",
    rebuild: "Rebuild in scenes",
    export: "Export",
    exportN: (n: number) => (n === 1 ? "Export 1 video" : `Export ${n} videos`),
    exportFoot: (fps: number) => `MP4, ${fps} frames/s`,
    play: "Play",
    pause: "Pause",
    compare: (n: number) => `Compare with version ${n}`,
    zone: "Draw a zone",
    fullscreen: "Full screen",
    scenes: "Scenes",
    shots: "Shots",
    texts: "Texts",
    voice: "Voice",
    messages: "Messages",
    timeline: "Timeline",
    transcript: "Transcript",
    rendering: "Rendering…",
    modified: "modified",
    shot: (n: number) => `Shot ${n}`,
    zoneLabel: "Zone",
    seconds: (s: string) => `${s} s`,
    addFormatAsk: (f: string, w: number, h: number) => `Add a ${f} version (${w} × ${h}) of this video, laid out again for this format rather than cropped.`,
    rebuildAsk: "Rebuild this video in editable scenes, with its manifest, so I can edit it and make a template of it.",
    rewriteAsk: (tc: string, before: string, after: string) => `Change the voice's sentence at ${tc}: « ${before} » becomes « ${after} ». Record it again and adjust the scene.`,
    undoAsk: (tc: string, before: string) => `Go back to the previous sentence at ${tc}: « ${before} ».`,
    changedBy: "Rewritten since the previous version",
    undo: "Undo",
    edit: "Edit",
    loading: "Loading the video…",
  },
  fr: {
    close: "Fermer l’éditeur",
    version: (n: number) => `Version ${n}`,
    imported: "Vidéo importée",
    all: "Tous",
    addFormat: "+ Format",
    customHint: (w: number, h: number) => `${w} × ${h}`,
    usage: { "9:16": "Reels, TikTok, Stories", "1:1": "Posts carrés", "4:5": "Fil Instagram", "16:9": "Site, YouTube" } as Record<string, string>,
    formatName: { "9:16": "Vertical 9:16", "1:1": "Carré 1:1", "4:5": "Portrait 4:5", "16:9": "Paysage 16:9" } as Record<string, string>,
    makeTemplate: "Créer un modèle",
    rebuild: "Reconstruire en scènes",
    export: "Exporter",
    exportN: (n: number) => (n === 1 ? "Exporter 1 vidéo" : `Exporter ${n} vidéos`),
    exportFoot: (fps: number) => `MP4, ${fps} images/s`,
    play: "Lire",
    pause: "Pause",
    compare: (n: number) => `Comparer à la version ${n}`,
    zone: "Entourer une zone",
    fullscreen: "Plein écran",
    scenes: "Scènes",
    shots: "Plans",
    texts: "Textes",
    voice: "Voix",
    messages: "Messages",
    timeline: "Timeline",
    transcript: "Transcript",
    rendering: "En rendu…",
    modified: "modifiée",
    shot: (n: number) => `Plan ${n}`,
    zoneLabel: "Zone",
    seconds: (s: string) => `${s} s`,
    addFormatAsk: (f: string, w: number, h: number) => `Ajoute une version ${f} (${w} × ${h}) de cette vidéo, recomposée pour ce format plutôt que rognée.`,
    rebuildAsk: "Reconstruis cette vidéo en scènes modifiables, avec son manifeste, pour que je puisse la retoucher et en faire un modèle.",
    rewriteAsk: (tc: string, before: string, after: string) => `Change la phrase de la voix à ${tc} : « ${before} » devient « ${after} ». Réenregistre-la et recale la scène.`,
    undoAsk: (tc: string, before: string) => `Reviens à la phrase précédente à ${tc} : « ${before} ».`,
    changedBy: "Réécrite depuis la version précédente",
    undo: "Annuler",
    edit: "Modifier",
    loading: "Chargement de la vidéo…",
  },
});

/** What the composer attaches to a message written beside the editor. */
export type EditorContext = { ref: VideoRef; formats: number; fps: number };

export type VideoEditorHandle = {
  /** The frame on screen, with the zone drawn on it. */
  capture: () => Promise<Blob | null>;
  /** The message is sent: the range and the zone it pointed at are cleared. */
  reset: () => void;
};

type Props = {
  conversationId: string;
  attachmentId: string;
  messages: Message[];
  /** A reply is being written in the conversation. */
  busy: boolean;
  /** Another version or format of the video comes to the front. */
  onSelect: (attachmentId: string) => void;
  onClose: () => void;
  /** The moment, zone and format a message written now is about (null: none). */
  onContext: (context: EditorContext | null) => void;
  /** Sends a message about the video at once (a format to add, a sentence to rewrite). */
  onRequest: (text: string, ref: VideoRef) => void;
  ref?: Ref<VideoEditorHandle>;
};

const LABEL_W = 72;
const PAD = 28;

const fmtSeconds = (s: number) => String(Math.round(s * 10) / 10).replace(".", ",");

/** Fits a box of `ratio` in `w × h`. */
const fit = (w: number, h: number, ratio: number) => (w / h > ratio ? { width: Math.round(h * ratio), height: Math.round(h) } : { width: Math.round(w), height: Math.round(w / ratio) });

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ width: e!.contentRect.width, height: e!.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** Discreet text tabs, the active one on a light background (the app's view filters). */
function TextTabs<T extends string>({ items, value, onChange }: { items: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="flex items-center gap-0.5">
      {items.map((i) => (
        <button
          key={i.value}
          role="tab"
          type="button"
          aria-selected={i.value === value}
          onClick={() => onChange(i.value)}
          className={cn(
            "rounded-md px-2 py-1 text-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            i.value === value ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {i.label}
        </button>
      ))}
    </div>
  );
}

/** A ratio drawn as a small frame, at the start of a format's menu item. */
function RatioMark({ format }: { format: string }) {
  const r = formatRatio(format);
  const w = r >= 1 ? 14 : Math.round(14 * r);
  const h = r >= 1 ? Math.round(14 / r) : 14;
  return (
    <span className="flex size-4 items-center justify-center">
      <span className="rounded-[2px] border-[1.5px] border-current" style={{ width: w, height: h }} />
    </span>
  );
}

export function VideoEditor({ conversationId, attachmentId, messages, busy, onSelect, onClose, onContext, onRequest, ref }: Props) {
  const t = useT(strings);
  const items = useVideoItems(messages);
  const family = useMemo(() => videoFamily(items, attachmentId), [items, attachmentId]);
  const item = family.current;
  const manifest = item?.manifest ?? null;
  const fps = manifest?.fps ?? 60;
  const versionIndex = family.versions.findIndex((v) => v === family.version);
  const versionNumber = family.version?.version ?? 1;
  const previous = versionIndex > 0 ? family.versions[versionIndex - 1] : null;

  const video = useRef<HTMLVideoElement>(null);
  const others = useRef(new Map<string, HTMLVideoElement>());
  const box = useRef<HTMLDivElement>(null);
  const [stageRef, stage] = useSize<HTMLDivElement>();
  const [trackRef, track] = useSize<HTMLDivElement>();
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [range, setRange] = useState<{ start: number; end: number } | null>(null);
  const [zone, setZone] = useState<VideoZone | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [compare, setCompare] = useState(false);
  const [view, setView] = useState<"one" | "all">("one");
  const [tab, setTab] = useState<"timeline" | "transcript">("timeline");

  const src = item ? attachmentUrl(item.attachment.id) : null;
  const format = item ? itemFormat(item, natural ?? undefined) : "16:9";
  const ratio = natural ? natural.width / natural.height : formatRatio(format);
  const formats = (family.version?.files ?? []).map((f) => ({ item: f, format: itemFormat(f, f.attachment.id === attachmentId ? (natural ?? undefined) : undefined) }));
  const compareItem = previous ? (previous.files.find((f) => itemFormat(f) === format) ?? previous.files[0]!) : null;

  // A new file in front: from its start, nothing drawn.
  useEffect(() => {
    setRange(null);
    setZone(null);
    setDrawing(false);
    setNatural(null);
  }, [attachmentId]);
  useEffect(() => {
    if (!previous) setCompare(false);
  }, [previous]);

  /* ---------- playing, the others following ---------- */

  const each = (fn: (v: HTMLVideoElement) => void) => others.current.forEach((v) => fn(v));
  const seek = (to: number) => {
    const v = video.current;
    const d = v?.duration || duration;
    const at = Math.max(0, Math.min(to, d || 0));
    if (v) v.currentTime = at;
    each((o) => (o.currentTime = Math.min(at, o.duration || at)));
    setTime(at);
  };
  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
      each((o) => void o.play().catch(() => {}));
    } else {
      v.pause();
      each((o) => o.pause());
    }
  };
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = video.current;
      if (v) {
        setTime(v.currentTime);
        each((o) => {
          if (Math.abs(o.currentTime - v.currentTime) > 0.15) o.currentTime = v.currentTime;
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  useImperativeHandle(
    ref,
    () => ({
      capture: () => (video.current ? captureFrame(video.current, zone ?? undefined) : Promise.resolve(null)),
      reset: () => {
        setRange(null);
        setZone(null);
        setDrawing(false);
      },
    }),
    [zone],
  );

  /* ---------- what a message written now is about ---------- */

  const step = 1 / fps;
  const snapped = Math.round(time / step) * step;
  useEffect(() => {
    if (!item) return onContext(null);
    // While it plays, the thread isn't redrawn each frame: the moment is given once it stops.
    if (playing) return;
    const shownTime = snapped;
    onContext({
      ref: {
        attachmentId: item.attachment.id,
        start: range ? range.start : shownTime,
        ...(range && { end: range.end }),
        ...(zone && { zone }),
        ...(formats.length > 1 && view === "one" && { format }),
      },
      formats: formats.length,
      fps,
    });
  }, [item?.attachment.id, playing, snapped, range?.start, range?.end, zone?.x, zone?.y, zone?.w, zone?.h, format, formats.length, view, fps]);
  useEffect(() => () => onContext(null), []);

  /* ---------- the timeline's lanes ---------- */

  const shots = useShots(manifest?.scenes?.length ? null : src, duration);
  const blocks = manifest?.scenes?.length
    ? manifest.scenes.map((s) => ({ name: s.name, start: s.start, end: Math.min(s.end, duration || s.end) }))
    : (shots ?? []).map((s, i) => ({ name: t.shot(i + 1), start: s.start, end: s.end }));
  const trackW = Math.max(0, track.width - LABEL_W - PAD * 2);
  const x = (s: number) => (duration ? (s / duration) * trackW : 0);
  const thumbW = Math.round(74 * Math.min(ratio, 16 / 9));
  const thumbTimes = useMemo(() => {
    if (!trackW || !duration) return [];
    return blocks.flatMap((b) => {
      const w = Math.max(1, x(b.end) - x(b.start) - 3);
      const n = Math.max(1, Math.ceil(w / thumbW));
      return Array.from({ length: n }, (_, k) => Math.round((b.start + Math.min(b.end - b.start, ((k + 0.5) * (b.end - b.start)) / n)) * 4) / 4);
    });
  }, [blocks.map((b) => `${b.start}-${b.end}`).join(","), trackW, duration, thumbW]);
  const frameAt = useFrames(src, thumbTimes, Math.round(thumbW * 2));

  // Messages written about this video: where they point, and whether a later version answered them.
  const pointed = messages.flatMap((m) => {
    const v = m.data?.video;
    if (!v || !family.ids.has(v.attachmentId) || v.whole) return [];
    const answered = items.some((i) => family.ids.has(i.attachment.id) && i.fromBot && i.createdAt > m.createdAt);
    return [{ id: m.id, start: v.start, end: v.end, answered }];
  });
  const rendering = busy ? pointed.filter((p) => !p.answered).at(-1) : undefined;
  const modifiedScenes = useMemo(() => {
    if (!previous || !manifest?.scenes) return new Set<string>();
    const before = previous.files[0]?.manifest?.scenes ?? [];
    return new Set(manifest.scenes.filter((s) => !before.some((b) => b.name === s.name && Math.abs(b.start - s.start) < 0.05 && Math.abs(b.end - s.end) < 0.05)).map((s) => s.name));
  }, [previous, manifest]);

  const transcript = manifest?.transcript ?? [];
  const lanes = [
    { key: "scenes", label: manifest?.scenes?.length ? t.scenes : t.shots, height: 104 },
    ...(manifest?.texts?.length ? [{ key: "texts", label: t.texts, height: 26 }] : []),
    ...(transcript.length ? [{ key: "voice", label: t.voice, height: 28 }] : []),
    { key: "messages", label: t.messages, height: 22 },
  ];
  let top = 40;
  const laneTop: Record<string, number> = {};
  for (const l of lanes) {
    laneTop[l.key] = top;
    top += l.height + 10;
  }
  const lanesBottom = top;

  /* ---------- ruler: a press seeks, a drag picks a range ---------- */

  const timeAt = (clientX: number) => {
    const el = trackRef.current;
    if (!el || !duration) return 0;
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(duration, ((clientX - r.left - LABEL_W - PAD) / trackW) * duration));
  };
  const drag = useRef<{ from: number; x: number; moved: boolean } | null>(null);
  const onRulerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { from: timeAt(e.clientX), x: e.clientX, moved: false };
  };
  const onRulerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    if (Math.abs(e.clientX - d.x) > 4) d.moved = true;
    if (d.moved) {
      const now = timeAt(e.clientX);
      const frame = (v: number) => Math.round(v * fps) / fps;
      setRange({ start: frame(Math.min(d.from, now)), end: frame(Math.max(d.from, now)) });
    }
  };
  const onRulerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (!d.moved) {
      setRange(null);
      seek(timeAt(e.clientX));
    } else if (range) seek(range.start);
  };

  /* ---------- the zone drawn on the frame ---------- */

  const zoneDrag = useRef<{ x: number; y: number } | null>(null);
  const local = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
  };

  /* ---------- the stage: one video, two to compare, or every format ---------- */

  const stageW = Math.max(0, stage.width);
  const stageH = Math.max(0, stage.height);
  const single = fit(stageW, stageH, ratio);
  const half = fit(Math.max(0, (stageW - 16) / 2), Math.max(0, stageH - 28), ratio);
  const allH = Math.max(0, Math.min(stageH - 28, (stageW - (formats.length - 1) * 16) / Math.max(0.1, formats.reduce((s, f) => s + formatRatio(f.format), 0))));

  // One callback per video, kept: a new one each render would detach and seek it again every frame.
  const otherRefs = useRef(new Map<string, (el: HTMLVideoElement | null) => void>());
  const registerOther = (id: string) => {
    let cb = otherRefs.current.get(id);
    if (!cb) {
      cb = (el: HTMLVideoElement | null) => {
        if (el) {
          others.current.set(id, el);
          // Once it can seek: at the same instant as the video in front.
          const sync = () => {
            el.currentTime = Math.min(video.current?.currentTime ?? 0, el.duration || 0);
            if (video.current && !video.current.paused) void el.play().catch(() => {});
          };
          if (el.readyState >= 1) sync();
          else el.addEventListener("loadedmetadata", sync, { once: true });
        } else others.current.delete(id);
      };
      otherRefs.current.set(id, cb);
    }
    return cb;
  };

  const exportable = formats.length ? formats : item ? [{ item, format }] : [];
  const [checked, setChecked] = useState<Set<string>>(new Set());
  useEffect(() => setChecked(new Set(exportable.map((f) => f.item.attachment.id))), [family.version?.version, exportable.length]);
  const download = () =>
    exportable
      .filter((f) => checked.has(f.item.attachment.id))
      .forEach((f, i) =>
        setTimeout(() => {
          const a = document.createElement("a");
          a.href = attachmentUrl(f.item.attachment.id, true);
          a.download = f.item.attachment.name;
          a.click();
        }, i * 400),
      );

  const [templateOpen, setTemplateOpen] = useState(false);
  const imported = item && !item.fromBot && !manifest;

  const onKeyDown = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest("input, textarea, [contenteditable=true]")) return;
    if (e.key === " ") {
      e.preventDefault();
      toggle();
    } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      seek(time + (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 1 : step));
    } else if (e.key === "Escape") {
      if (drawing) setDrawing(false);
      else if (zone) setZone(null);
      else if (range) setRange(null);
    }
  };

  const mainVideo = () => (
      <video
        ref={video}
        key={src}
        src={src!}
        playsInline
        preload="auto"
        onClick={() => !drawing && toggle()}
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration);
          setNatural({ width: e.currentTarget.videoWidth, height: e.currentTarget.videoHeight });
          if (time) e.currentTarget.currentTime = Math.min(time, e.currentTarget.duration);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onSeeked={(e) => !playing && setTime(e.currentTarget.currentTime)}
        className="block size-full rounded-md bg-black object-contain"
      />
    );

  if (!item || !src) return <div className="flex h-full items-center justify-center text-sm text-muted-foreground">{t.loading}</div>;

  const title = manifest?.title ?? item.attachment.name;
  const fsTarget = () => void box.current?.requestFullscreen();

  return (
    <section tabIndex={-1} onKeyDown={onKeyDown} className="flex h-full min-w-0 flex-col bg-background outline-none">
      {/* Figma « 2 · Éditeur »: back, the title, its version, then the formats and the actions. */}
      <header className="flex h-12 shrink-0 items-center gap-2 pr-4 pl-3">
        <Button variant="ghost" size="icon-sm" aria-label={t.close} onClick={onClose} className="text-muted-foreground">
          <ChevronLeftIcon />
        </Button>
        <h2 className="min-w-0 truncate text-[15px] font-semibold">{title}</h2>
        {imported ? (
          <span className="shrink-0 text-sm text-muted-foreground">{t.imported}</span>
        ) : family.versions.length > 1 ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="text-muted-foreground" />}>
              {t.version(versionNumber)}
              <ChevronDownIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-44">
              <DropdownMenuGroup>
                {[...family.versions].reverse().map((v) => (
                  <DropdownMenuItem key={v.version} onClick={() => onSelect((v.files.find((f) => itemFormat(f) === format) ?? v.files[0]!).attachment.id)}>
                    {v.version === versionNumber ? <CheckIcon /> : <span className="size-4" />}
                    {t.version(v.version)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span className="shrink-0 text-sm text-muted-foreground">{t.version(versionNumber)}</span>
        )}
        <div className="flex-1" />
        <div className="flex items-center gap-0.5">
          {formats.length > 1 && (
            <TextTabs
              items={[{ value: "all", label: t.all }, ...formats.map((f) => ({ value: f.item.attachment.id, label: f.format }))]}
              value={view === "all" ? "all" : attachmentId}
              onChange={(v) => {
                if (v === "all") setView("all");
                else {
                  setView("one");
                  onSelect(v);
                }
              }}
            />
          )}
          {formats.length <= 1 && <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium">{format}</span>}
          {!imported && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className="rounded-md px-2 py-1 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50" />}>
                {t.addFormat}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuGroup>
                  {VIDEO_FORMATS.filter((f) => !formats.some((x) => x.format === f.format) && f.format !== format).map((f) => (
                    <DropdownMenuItem key={f.format} onClick={() => onRequest(t.addFormatAsk(f.format, f.width, f.height), { attachmentId, start: 0, whole: true })}>
                      <RatioMark format={f.format} />
                      <span className="flex min-w-0 flex-col">
                        <span className="font-medium">{t.formatName[f.format]}</span>
                        <span className="text-xs text-muted-foreground">
                          {t.customHint(f.width, f.height)}, {t.usage[f.format]}
                        </span>
                      </span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        {imported ? (
          <Button variant="secondary" size="sm" onClick={() => onRequest(t.rebuildAsk, { attachmentId, start: 0, whole: true })}>
            {t.rebuild}
          </Button>
        ) : (
          <Button variant="secondary" size="sm" onClick={() => setTemplateOpen(true)}>
            {t.makeTemplate}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button size="sm" />}>{t.export}</DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuGroup>
              {exportable.map((f) => (
                <DropdownMenuCheckboxItem
                  key={f.item.attachment.id}
                  checked={checked.has(f.item.attachment.id)}
                  onCheckedChange={(on) =>
                    setChecked((s) => {
                      const next = new Set(s);
                      if (on) next.add(f.item.attachment.id);
                      else next.delete(f.item.attachment.id);
                      return next;
                    })
                  }
                  closeOnClick={false}
                >
                  <span className="font-medium">{f.format}</span>
                  <span className="ml-auto text-xs text-muted-foreground">
                    {f.item.manifest?.width && f.item.manifest.height
                      ? t.customHint(f.item.manifest.width, f.item.manifest.height)
                      : f.item.attachment.id === attachmentId && natural
                        ? t.customHint(natural.width, natural.height)
                        : ""}
                  </span>
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <div className="flex items-center gap-2 px-1.5 py-1">
              <DropdownMenuLabel className="flex-1 px-0">{t.exportFoot(fps)}</DropdownMenuLabel>
              <Button size="xs" disabled={!checked.size} onClick={download}>
                {t.exportN(checked.size)}
              </Button>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <div ref={box} className="flex min-h-0 flex-1 flex-col bg-background">
        <div ref={stageRef} className="relative mx-7 mt-2 min-h-0 flex-1">
          <div className="absolute inset-0 flex items-center justify-center gap-4">
            {view === "all" && formats.length > 1 ? (
              formats.map((f) =>
                f.item.attachment.id === attachmentId ? (
                  <figure key={f.item.attachment.id} className="flex flex-col gap-2" style={{ width: allH * formatRatio(f.format) }}>
                    {mainVideo()}
                    <figcaption className="text-xs text-muted-foreground">{f.format}</figcaption>
                  </figure>
                ) : (
                  <figure key={f.item.attachment.id} className="flex flex-col gap-2" style={{ width: allH * formatRatio(f.format) }}>
                    <video ref={registerOther(f.item.attachment.id)} src={attachmentUrl(f.item.attachment.id)} muted playsInline preload="auto" className="w-full rounded-md bg-black" style={{ height: allH }} />
                    <figcaption className="text-xs text-muted-foreground">{f.format}</figcaption>
                  </figure>
                ),
              )
            ) : compare && compareItem ? (
              <>
                <figure className="flex flex-col gap-2">
                  <figcaption className="text-sm font-medium">{t.version(previous!.version)}</figcaption>
                  <video ref={registerOther(compareItem.attachment.id)} src={attachmentUrl(compareItem.attachment.id)} muted playsInline preload="auto" className="rounded-md bg-black" style={half} />
                </figure>
                <figure className="flex flex-col gap-2">
                  <figcaption className="text-sm font-medium">{t.version(versionNumber)}</figcaption>
                  <div style={half}>
                    {mainVideo()}
                  </div>
                </figure>
              </>
            ) : (
              <div className="relative" style={single}>
                {mainVideo()}
                {/* Drawing: a drag on the frame draws the zone; the zone stays until removed. */}
                <div
                  className={cn("absolute inset-0", drawing ? "cursor-crosshair" : "pointer-events-none")}
                  onPointerDown={(e) => {
                    if (!drawing) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const p = local(e);
                    zoneDrag.current = p;
                    setZone({ x: p.x, y: p.y, w: 0, h: 0 });
                  }}
                  onPointerMove={(e) => {
                    const from = zoneDrag.current;
                    if (!from || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
                    const p = local(e);
                    setZone({ x: Math.min(from.x, p.x), y: Math.min(from.y, p.y), w: Math.abs(p.x - from.x), h: Math.abs(p.y - from.y) });
                  }}
                  onPointerUp={() => {
                    zoneDrag.current = null;
                    setDrawing(false);
                    setZone((z) => (z && z.w > 0.01 && z.h > 0.01 ? z : null));
                  }}
                >
                  {zone && zone.w > 0 && (
                    <div
                      className="absolute rounded-md border-2 border-video-mark bg-video-mark/5"
                      style={{ left: `${zone.x * 100}%`, top: `${zone.y * 100}%`, width: `${zone.w * 100}%`, height: `${zone.h * 100}%` }}
                    >
                      <span className="absolute -bottom-6 left-0 rounded bg-video-mark px-1.5 py-0.5 text-[11px] font-medium text-white">{t.zoneLabel}</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex h-11 shrink-0 items-center gap-3 px-7">
          <Button variant="ghost" size="icon-sm" aria-label={playing ? t.pause : t.play} onClick={toggle}>
            {playing ? <PauseIcon className="fill-current" /> : <PlayIcon className="fill-current" />}
          </Button>
          <span className="font-mono text-xs tabular-nums">
            {timecode(snapped, fps)} <span className="text-muted-foreground">/ {timecode(duration, fps)}</span>
          </span>
          <div className="flex-1" />
          {previous && (
            <Button variant={compare ? "secondary" : "ghost"} size="sm" aria-pressed={compare} onClick={() => setCompare((c) => !c)}>
              {t.compare(previous.version)}
            </Button>
          )}
          {view === "one" && !compare && (
            <Button variant={drawing ? "secondary" : "ghost"} size="sm" aria-pressed={drawing} onClick={() => setDrawing((d) => !d)}>
              {t.zone}
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" aria-label={t.fullscreen} onClick={fsTarget} className="text-muted-foreground">
            <MaximizeIcon />
          </Button>
        </div>
      </div>

      <div className="relative h-[268px] shrink-0 border-t">
        {transcript.length > 0 && (
          <div className="absolute top-2 left-5 z-10">
            <TextTabs
              items={[
                { value: "timeline" as const, label: t.timeline },
                { value: "transcript" as const, label: t.transcript },
              ]}
              value={tab}
              onChange={setTab}
            />
          </div>
        )}
        {tab === "transcript" && transcript.length > 0 ? (
          <Transcript
            items={transcript}
            before={previous?.files[0]?.manifest?.transcript ?? null}
            time={time}
            fps={fps}
            onSeek={seek}
            onRewrite={(i, next) => {
              const s = transcript[i]!;
              onRequest(t.rewriteAsk(timecode(s.start, fps), s.text, next), { attachmentId, start: s.start, end: s.end });
            }}
            onUndo={(i, before) => {
              const s = transcript[i]!;
              onRequest(t.undoAsk(timecode(s.start, fps), before), { attachmentId, start: s.start, end: s.end });
            }}
          />
        ) : (
          <div ref={trackRef} className="absolute inset-0 overflow-hidden select-none">
            {/* Ruler: a press seeks, a drag picks a range (it goes with the next message). */}
            <div
              className="absolute top-0 right-0 h-8 cursor-pointer"
              style={{ left: LABEL_W + PAD }}
              onPointerDown={onRulerDown}
              onPointerMove={onRulerMove}
              onPointerUp={onRulerUp}
            >
              {duration > 0 &&
                Array.from({ length: Math.floor(duration / rulerStep(duration)) + 1 }, (_, i) => i * rulerStep(duration)).map((s) => (
                  <span key={s} className="absolute top-3 -translate-x-1/2 font-mono text-[11px] text-muted-foreground tabular-nums first:translate-x-0" style={{ left: x(s) }}>
                    {shortClock(s)}
                  </span>
                ))}
            </div>
            {lanes.map((l) => (
              <span key={l.key} className="absolute text-xs text-muted-foreground" style={{ left: PAD, top: laneTop[l.key]! + l.height / 2 - 8 }}>
                {l.label}
              </span>
            ))}
            {range && (
              <div className="pointer-events-none absolute border-x-2 border-video-mark bg-video-mark/15" style={{ left: LABEL_W + PAD + x(range.start), width: Math.max(2, x(range.end) - x(range.start)), top: 6, height: lanesBottom - 6 }} />
            )}
            <div className="absolute" style={{ left: LABEL_W + PAD, top: 0, width: trackW }} onPointerDown={(e) => e.target === e.currentTarget && seek(timeAt(e.clientX))}>
              {blocks.map((b) => {
                const left = x(b.start);
                const w = Math.max(2, x(b.end) - left - 3);
                const n = Math.max(1, Math.ceil(w / thumbW));
                const current = time >= b.start && time < b.end;
                const busyHere = rendering && b.start < (rendering.end ?? rendering.start + 1) && b.end > rendering.start;
                return (
                  <button
                    key={`${b.name}-${b.start}`}
                    type="button"
                    onClick={() => seek(b.start)}
                    className={cn("absolute overflow-hidden rounded-md border bg-card text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50", current && "ring-2 ring-foreground/70")}
                    style={{ left, width: w, top: laneTop.scenes, height: 104 }}
                  >
                    <span className="flex h-[74px] overflow-hidden bg-white">
                      {Array.from({ length: n }, (_, k) => {
                        const at = Math.round((b.start + Math.min(b.end - b.start, ((k + 0.5) * (b.end - b.start)) / n)) * 4) / 4;
                        const url = frameAt(at);
                        return url ? <img key={k} src={url} alt="" draggable={false} className="h-full shrink-0 border-r border-black/5 object-cover" style={{ width: thumbW }} /> : <span key={k} className="h-full shrink-0 bg-muted" style={{ width: thumbW }} />;
                      })}
                    </span>
                    {busyHere && <span className="absolute inset-x-0 top-0 flex h-[74px] items-center bg-background/70 px-2.5 text-xs font-medium text-muted-foreground">{t.rendering}</span>}
                    {w > 56 && (
                      <span className="flex items-center gap-1.5 truncate px-2 pt-2 text-xs">
                        <span className="truncate font-medium">{b.name}</span>
                        {w > 110 && <span className="shrink-0 text-muted-foreground">{modifiedScenes.has(b.name) ? t.modified : t.seconds(fmtSeconds(b.end - b.start))}</span>}
                      </span>
                    )}
                  </button>
                );
              })}
              {manifest?.texts?.map((s, i) => (
                <span
                  key={i}
                  title={s.text}
                  className="absolute flex items-center overflow-hidden rounded-sm bg-muted px-1.5 text-[11px] whitespace-nowrap text-muted-foreground"
                  style={{ left: x(s.start), width: Math.max(4, x(s.end) - x(s.start) - 2), top: laneTop.texts, height: 26 }}
                >
                  {s.text}
                </span>
              ))}
              {transcript.map((s, i) => (
                <span
                  key={i}
                  title={s.text}
                  className="absolute rounded-sm bg-muted-foreground/30"
                  style={{ left: x(s.start), width: Math.max(3, x(s.end) - x(s.start) - 2), top: laneTop.voice! + 6, height: 16 }}
                />
              ))}
              {pointed.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    seek(p.start);
                    document.getElementById(`msg-${p.id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
                  }}
                  className="absolute flex items-center outline-none"
                  style={{ left: x(p.start) - 5, top: laneTop.messages! + 6, height: 10 }}
                  aria-label={timecode(p.start, fps)}
                >
                  <span className={cn("size-2.5 rounded-full", p.answered ? "bg-muted-foreground/50" : "bg-foreground")} />
                  {p.end !== undefined && <span className={cn("h-1.5 rounded-full", p.answered ? "bg-muted-foreground/20" : "bg-foreground/30")} style={{ width: Math.max(0, x(p.end) - x(p.start) - 5) }} />}
                </button>
              ))}
            </div>
            {duration > 0 && (
              <div className="pointer-events-none absolute" style={{ left: LABEL_W + PAD + x(time) - 6, top: 8, height: lanesBottom - 8 }}>
                <span className="absolute top-[22px] left-0 h-3.5 w-3 rounded-[3px] bg-foreground" />
                <span className="absolute top-[30px] bottom-0 left-[5px] w-[1.5px] bg-foreground" />
              </div>
            )}
          </div>
        )}
      </div>
      <CreateTemplateDialog
        open={templateOpen}
        onOpenChange={setTemplateOpen}
        conversationId={conversationId}
        item={item}
        formats={formats.map((f) => f.format).length ? formats.map((f) => f.format) : [format]}
        duration={duration}
        poster={() => (video.current ? posterOf(video.current) : undefined)}
      />
    </section>
  );

}

/** Ruler marks: about every 70 px. */
function rulerStep(duration: number) {
  return [1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => duration / s <= 12) ?? 600;
}

/**
 * What the voice says, one sentence a row: a press goes there, a sentence is rewritten in place (the
 * bot records it again). A sentence changed since the previous version shows what it was, struck.
 */
function Transcript({
  items,
  before,
  time,
  fps,
  onSeek,
  onRewrite,
  onUndo,
}: {
  items: { start: number; end: number; text: string }[];
  before: { start: number; end: number; text: string }[] | null;
  time: number;
  fps: number;
  onSeek: (t: number) => void;
  onRewrite: (index: number, text: string) => void;
  onUndo: (index: number, before: string) => void;
}) {
  const t = useT(strings);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  return (
    <div className="absolute inset-0 overflow-y-auto px-5 pt-11 pb-4">
      <ol className="mx-auto flex max-w-3xl flex-col gap-0.5">
        {items.map((s, i) => {
          const was = before?.[i] && before[i]!.text !== s.text ? before[i]!.text : null;
          const current = time >= s.start && time < s.end;
          return (
            <li key={i} className={cn("rounded-lg px-3 py-2", current && "bg-muted")}>
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => onSeek(s.start)} className="font-mono text-xs text-muted-foreground tabular-nums outline-none hover:text-foreground">
                  {timecode(s.start, fps).slice(0, 5)}
                </button>
                {editing !== i && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(i);
                      setDraft(s.text);
                    }}
                    className="ml-auto text-xs text-muted-foreground outline-none hover:text-foreground"
                  >
                    {t.edit}
                  </button>
                )}
              </div>
              {editing === i ? (
                <Textarea
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => setEditing(null)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setEditing(null);
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      if (draft.trim() && draft.trim() !== s.text) onRewrite(i, draft.trim());
                      setEditing(null);
                    }
                  }}
                  className="mt-1 min-h-0 text-sm"
                />
              ) : (
                <p className={cn("mt-0.5 text-sm", time >= s.end && !current && "text-muted-foreground")}>
                  {was && <span className="mr-1 text-muted-foreground line-through">{was}</span>}
                  {s.text}
                </p>
              )}
              {was && editing !== i && (
                <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                  {t.changedBy}
                  <button type="button" onClick={() => onUndo(i, was)} className="font-medium text-foreground outline-none hover:underline">
                    {t.undo}
                  </button>
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
