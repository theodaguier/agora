import { formatOf, isManifestName, manifestFileFor, parseManifest, type VideoManifest, type VideoZone } from "@agora/core";
import { queryOptions, useQueries, useQuery } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { api, attachmentUrl, type Attachment, type Message, type VideoTemplate } from "@/lib/api";
import { fileKind, isVideo } from "@/lib/files";

/* ---------- the conversation's videos ---------- */

export type VideoEntry = {
  attachment: Attachment;
  /** The manifest file sent with it (same message). */
  manifestFile?: Attachment;
  messageId: string;
  createdAt: string;
  /** Sent by a bot (rendered) or by a person (uploaded). */
  fromBot: boolean;
};

const isVideoFile = (a: Attachment) => isVideo(a.mime) || ((a.mime === "application/octet-stream" || !a.mime) && fileKind(a.name) === "video");

/** Every video of the thread, oldest first, with the manifest sent beside it. */
export function videoEntries(messages: Message[]): VideoEntry[] {
  return messages.flatMap((m) => {
    const files = m.data?.attachments ?? [];
    return files.filter(isVideoFile).map((attachment) => ({
      attachment,
      manifestFile: manifestFileFor(attachment, files),
      messageId: m.id,
      createdAt: m.createdAt,
      fromBot: m.kind === "bot",
    }));
  });
}

export const manifestQuery = (fileId: string) =>
  queryOptions({
    queryKey: ["video-manifest", fileId],
    queryFn: async () => parseManifest(await (await fetch(attachmentUrl(fileId), { credentials: "include" })).json()),
    staleTime: Infinity,
  });

export type VideoItem = VideoEntry & { manifest: VideoManifest | null };

/** The thread's videos with their manifests read. */
export function useVideoItems(messages: Message[]): VideoItem[] {
  const entries = useMemo(() => videoEntries(messages), [messages]);
  const manifests = useQueries({ queries: entries.map((e) => ({ ...manifestQuery(e.manifestFile?.id ?? ""), enabled: !!e.manifestFile })) });
  return entries.map((e, i) => ({ ...e, manifest: e.manifestFile ? (manifests[i]?.data ?? null) : null }));
}

export type VideoVersion = { version: number; files: VideoItem[] };

/** One video's versions (each with its formats), from the manifests' id; without one, the file alone. */
export function videoFamily(items: VideoItem[], attachmentId: string) {
  const current = items.find((i) => i.attachment.id === attachmentId) ?? null;
  const id = current?.manifest?.id;
  const members = id ? items.filter((i) => i.manifest?.id === id) : current ? [current] : [];
  const byVersion = new Map<number, VideoItem[]>();
  members.forEach((m, index) => {
    const v = m.manifest?.version ?? index + 1;
    byVersion.set(v, [...(byVersion.get(v) ?? []), m]);
  });
  const versions: VideoVersion[] = [...byVersion.entries()].sort((a, b) => a[0] - b[0]).map(([version, files]) => ({ version, files }));
  const version = versions.find((v) => v.files.some((f) => f.attachment.id === attachmentId)) ?? null;
  return { current, versions, version, ids: new Set(members.map((m) => m.attachment.id)) };
}

/** A video's format: its manifest's, else read from its size once loaded. */
export const itemFormat = (item: VideoItem, size?: { width: number; height: number }) =>
  item.manifest?.format ?? (item.manifest?.width && item.manifest.height ? formatOf(item.manifest.width, item.manifest.height) : size ? formatOf(size.width, size.height) : "16:9");

/** Files the thread doesn't show: a video's manifest is read by the editor, not sent to read. */
export const isHiddenFile = (a: { name: string }) => isManifestName(a.name);

/* ---------- opening the editor from the thread ---------- */

export type VideoOpener = {
  open: (attachmentId: string) => void;
  /** Its title and version, for the card's foot. */
  label: (attachmentId: string) => { title: string; version: number | null } | null;
};

export const VideoOpenContext = createContext<VideoOpener | null>(null);
export const useVideoOpener = () => useContext(VideoOpenContext);

/* ---------- frames ---------- */

function waitFor(el: HTMLMediaElement, event: string) {
  return new Promise<void>((resolve, reject) => {
    const ok = () => (cleanup(), resolve());
    const ko = () => (cleanup(), reject(new Error("media")));
    const cleanup = () => {
      el.removeEventListener(event, ok);
      el.removeEventListener("error", ko);
    };
    el.addEventListener(event, ok, { once: true });
    el.addEventListener("error", ko, { once: true });
  });
}

/** A hidden copy of a video to read frames from, without moving the one on screen. */
async function frameReader(src: string) {
  const v = document.createElement("video");
  v.muted = true;
  v.preload = "auto";
  v.playsInline = true;
  v.src = src;
  await waitFor(v, "loadeddata");
  return v;
}

async function seek(v: HTMLVideoElement, t: number) {
  if (Math.abs(v.currentTime - t) < 0.001) return;
  const done = waitFor(v, "seeked");
  v.currentTime = t;
  await done;
}

/** Thumbnails at the given times (a JPEG data URL each), filled in as they are read. */
export function useFrames(src: string | null, times: number[], width = 192) {
  const key = times.map((t) => t.toFixed(2)).join(",");
  const [frames, setFrames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!src || !times.length) return;
    let live = true;
    (async () => {
      try {
        const v = await frameReader(src);
        const h = Math.round((width * v.videoHeight) / (v.videoWidth || 16)) || Math.round((width * 9) / 16);
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = h;
        const ctx = canvas.getContext("2d")!;
        for (const t of times) {
          if (!live) break;
          await seek(v, Math.min(t, Math.max(0, v.duration - 0.05)));
          ctx.drawImage(v, 0, 0, width, h);
          const url = canvas.toDataURL("image/jpeg", 0.7);
          if (live) setFrames((f) => ({ ...f, [t.toFixed(2)]: url }));
        }
        v.removeAttribute("src");
        v.load();
      } catch {
        // Unreadable: the lane keeps its plain blocks.
      }
    })();
    return () => {
      live = false;
    };
  }, [src, key, width]);
  return (t: number) => frames[t.toFixed(2)];
}

/**
 * The cuts of a video without manifest (uploaded, or rendered before manifests): small frames every
 * half second, a cut where one differs much more from the previous than usual. Returns the shots.
 */
export function useShots(src: string | null, duration: number) {
  const [shots, setShots] = useState<{ start: number; end: number }[] | null>(null);
  useEffect(() => {
    setShots(null);
    if (!src || !duration) return;
    let live = true;
    (async () => {
      try {
        const v = await frameReader(src);
        const step = Math.max(0.5, duration / 240);
        const canvas = document.createElement("canvas");
        canvas.width = 32;
        canvas.height = 18;
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        let prev: Uint8ClampedArray | null = null;
        const diffs: { t: number; d: number }[] = [];
        for (let t = 0; t < duration && live; t += step) {
          await seek(v, t);
          ctx.drawImage(v, 0, 0, 32, 18);
          const px = ctx.getImageData(0, 0, 32, 18).data;
          if (prev) {
            let sum = 0;
            for (let i = 0; i < px.length; i += 4) sum += Math.abs(px[i]! - prev[i]!) + Math.abs(px[i + 1]! - prev[i + 1]!) + Math.abs(px[i + 2]! - prev[i + 2]!);
            diffs.push({ t, d: sum / (px.length * 0.75) });
          }
          prev = new Uint8ClampedArray(px);
        }
        v.removeAttribute("src");
        v.load();
        if (!live) return;
        const sorted = [...diffs].map((x) => x.d).sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
        const cuts = diffs.filter((x) => x.d > Math.max(18, median * 4)).map((x) => x.t);
        const bounds = [0, ...cuts.filter((c, i, all) => c - (all[i - 1] ?? 0) >= 1), duration];
        setShots(bounds.slice(0, -1).map((start, i) => ({ start, end: bounds[i + 1]! })).filter((s) => s.end - s.start > 0.2));
      } catch {
        if (live) setShots([{ start: 0, end: duration }]);
      }
    })();
    return () => {
      live = false;
    };
  }, [src, duration]);
  return shots;
}

/** The frame on screen as a JPEG, with the zone drawn on it (sent with the message: the bot sees it). */
export async function captureFrame(video: HTMLVideoElement, zone?: VideoZone, maxWidth = 1280): Promise<Blob | null> {
  if (!video.videoWidth) return null;
  const scale = Math.min(1, maxWidth / video.videoWidth);
  const w = Math.round(video.videoWidth * scale);
  const h = Math.round(video.videoHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(video, 0, 0, w, h);
  if (zone) {
    ctx.strokeStyle = "#1a6fe1";
    ctx.lineWidth = Math.max(3, Math.round(w / 320));
    ctx.strokeRect(zone.x * w, zone.y * h, zone.w * w, zone.h * h);
  }
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", 0.85));
}

/** A small poster for the template library. */
export function posterOf(video: HTMLVideoElement, width = 480): string | undefined {
  if (!video.videoWidth) return undefined;
  const h = Math.round((width * video.videoHeight) / video.videoWidth);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(video, 0, 0, width, h);
  return canvas.toDataURL("image/jpeg", 0.75);
}

/* ---------- templates ---------- */

export const videoTemplatesQuery = queryOptions({ queryKey: ["video-templates"], queryFn: () => api<VideoTemplate[]>("/video-templates") });

export const useVideoTemplates = (enabled = true) => useQuery({ ...videoTemplatesQuery, enabled }).data ?? [];
