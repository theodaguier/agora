import { queryOptions } from "@tanstack/react-query";
import type { ArtifactDto, ArtifactShareMode, ArtifactSummary, ArtifactTheme } from "@agora/core";
import { api } from "./api";

const path = (id: string, rest = "") => `/artifacts/${encodeURIComponent(id)}${rest}`;

/** Every artifact of the reader's conversations, the latest changed first. */
export const artifactsQuery = queryOptions({ queryKey: ["artifacts"], queryFn: () => api<ArtifactSummary[]>("/artifacts") });

/** An artifact, its versions and its share link. */
export const artifactQuery = (id: string) => queryOptions({ queryKey: ["artifact", id], queryFn: () => api<ArtifactDto>(path(id)) });

export const setArtifactShare = (id: string, mode: ArtifactShareMode) => api<ArtifactDto>(path(id, "/share"), { method: "PATCH", body: JSON.stringify({ mode }) });

/** A version's page as the app's frame loads it (the latest without `version`; `still`: a thumbnail's, that doesn't play). */
export const artifactContentUrl = (id: string, version?: number, theme?: ArtifactTheme, still?: boolean) => {
  const q = new URLSearchParams({ ...(version && { v: String(version) }), ...(theme && { theme }), ...(still && { still: "1" }) }).toString();
  return `/api${path(id, "/content")}${q ? `?${q}` : ""}`;
};

export const renameArtifact = (id: string, title: string) => api<ArtifactDto>(path(id), { method: "PATCH", body: JSON.stringify({ title }) });
export const deleteArtifact = (id: string) => api<void>(path(id), { method: "DELETE" });

/** The share link, absolute: what is copied and sent around. */
export const artifactShareUrl = (artifact: ArtifactDto) => new URL(artifact.sharePath, window.location.origin).toString();
