import { shortClock } from "@agora/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronLeftIcon, LayersIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Item, ItemActions, ItemContent, ItemGroup, ItemTitle } from "@/components/ui/item";
import { Switch } from "@/components/ui/switch";
import { defineMessages, useT } from "@/i18n";
import { createVideoTemplate, deleteVideoTemplate, type VideoTemplate } from "@/lib/api";
import { confirmAction } from "@/lib/confirm";
import { useVideoTemplates, videoTemplatesQuery, type VideoItem } from "@/lib/video";

const strings = defineMessages({
  en: {
    newTitle: "New template",
    newDescription: "The next videos start from this one: what you mark as changing is filled for each, the rest stays as it is.",
    name: "Name",
    from: "From",
    changes: "Changes with each video",
    noVariables: "This video doesn't list what changes: the agent will work it out from your message.",
    keeps: "The rhythm, camera moves, cursor and typography stay those of this video.",
    cancel: "Cancel",
    create: "Create the template",
    created: "Template created",
    templates: "Templates",
    allTemplates: "All templates…",
    meta: (d: string, formats: string[]) => `${d}, ${formats.join(", ")}`,
    after: (name: string) => `From « ${name} »`,
    use: "Use",
    remove: "Delete",
    removeTitle: (name: string) => `Delete « ${name} »?`,
    removeBody: "Videos already made from it stay as they are.",
    empty: "No template yet. Open a video in the editor, then « Create a template ».",
    back: "Back",
    version: (n: number) => `version ${n}`,
  },
  fr: {
    newTitle: "Nouveau modèle",
    newDescription: "Les prochaines vidéos partent de celle-ci : ce que tu marques comme variable est rempli pour chacune, le reste ne bouge pas.",
    name: "Nom",
    from: "À partir de",
    changes: "Change à chaque vidéo",
    noVariables: "Cette vidéo ne dit pas ce qui change : l’agent le déduira de ton message.",
    keeps: "Le rythme, les mouvements de caméra, le curseur et la typographie restent ceux de cette vidéo.",
    cancel: "Annuler",
    create: "Créer le modèle",
    created: "Modèle créé",
    templates: "Modèles",
    allTemplates: "Tous les modèles…",
    meta: (d: string, formats: string[]) => `${d}, en ${formats.join(", ")}`,
    after: (name: string) => `D’après « ${name} »`,
    use: "Utiliser",
    remove: "Supprimer",
    removeTitle: (name: string) => `Supprimer « ${name} » ?`,
    removeBody: "Les vidéos déjà faites à partir de lui restent telles quelles.",
    empty: "Aucun modèle pour l’instant. Ouvre une vidéo dans l’éditeur, puis « Créer un modèle ».",
    back: "Retour",
    version: (n: number) => `version ${n}`,
  },
});

/** « Créer un modèle » in the editor: its name, and for each variable whether it changes. */
export function CreateTemplateDialog({
  open,
  onOpenChange,
  conversationId,
  item,
  formats,
  duration,
  poster,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversationId: string;
  item: VideoItem;
  formats: string[];
  duration: number;
  poster: () => string | undefined;
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>{open && <CreateForm conversationId={conversationId} item={item} formats={formats} duration={duration} poster={poster} onDone={() => onOpenChange(false)} />}</Dialog>;
}

function CreateForm({ conversationId, item, formats, duration, poster, onDone }: { conversationId: string; item: VideoItem; formats: string[]; duration: number; poster: () => string | undefined; onDone: () => void }) {
  const t = useT(strings);
  const qc = useQueryClient();
  const m = item.manifest;
  const [name, setName] = useState(m?.title ?? "");
  const [vars, setVars] = useState(() => (m?.variables ?? []).map((v) => ({ ...v, variable: true })));
  const create = useMutation({
    mutationFn: () => createVideoTemplate({ name: name.trim(), conversationId, attachmentId: item.attachment.id, variables: vars, formats, duration, poster: poster() }),
    onSuccess: (row) => {
      qc.setQueryData<VideoTemplate[]>(videoTemplatesQuery.queryKey, (old) => [row, ...(old ?? [])]);
      onDone();
    },
    meta: { success: t.created },
  });
  const source = `${m?.title ?? item.attachment.name}${m?.version ? `, ${t.version(m.version)}` : ""}`;
  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{t.newTitle}</DialogTitle>
        <DialogDescription>{t.newDescription}</DialogDescription>
      </DialogHeader>
      <form
        id="new-video-template"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate();
        }}
      >
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="template-name">{t.name}</FieldLabel>
            <Input id="template-name" autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
          </Field>
          <ItemGroup className="gap-0 rounded-lg border">
            <Item size="sm">
              <ItemContent>
                <ItemTitle>{t.from}</ItemTitle>
              </ItemContent>
              <ItemActions className="text-sm text-muted-foreground">
                {source}, {shortClock(duration)}
              </ItemActions>
            </Item>
          </ItemGroup>
          <Field>
            <FieldLabel>{t.changes}</FieldLabel>
            {vars.length ? (
              <ItemGroup className="gap-0 rounded-lg border">
                {vars.map((v, i) => (
                  <Item key={v.key} size="sm">
                    <ItemContent className="min-w-0">
                      <ItemTitle>{v.label}</ItemTitle>
                    </ItemContent>
                    <ItemActions className="min-w-0">
                      <span className="truncate text-sm text-muted-foreground">{v.value}</span>
                      <Switch checked={v.variable} onCheckedChange={(on) => setVars((xs) => xs.map((x, j) => (j === i ? { ...x, variable: on } : x)))} aria-label={v.label} />
                    </ItemActions>
                  </Item>
                ))}
              </ItemGroup>
            ) : (
              <p className="text-sm text-muted-foreground">{t.noVariables}</p>
            )}
            <p className="text-xs text-muted-foreground">{t.keeps}</p>
          </Field>
        </FieldGroup>
      </form>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>{t.cancel}</DialogClose>
        <Button type="submit" form="new-video-template" disabled={!name.trim() || create.isPending}>
          {t.create}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function Poster({ template, className }: { template: VideoTemplate; className?: string }) {
  return template.poster ? (
    <img src={template.poster} alt="" className={className} />
  ) : (
    <span className={`flex items-center justify-center bg-muted text-muted-foreground ${className ?? ""}`}>
      <LayersIcon />
    </span>
  );
}

const metaLine = (t: { meta: (d: string, formats: string[]) => string }, x: VideoTemplate) => t.meta(shortClock(x.duration), x.formats.length ? x.formats : ["16:9"]);

/** The composer's « + » menu: the latest templates, then the whole library. */
export function TemplateMenuItems({ onPick, onAll }: { onPick: (t: VideoTemplate) => void; onAll: () => void }) {
  const t = useT(strings);
  const templates = useVideoTemplates();
  if (!templates.length) return null;
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>{t.templates}</DropdownMenuLabel>
      {templates.slice(0, 4).map((x) => (
        <DropdownMenuItem key={x.id} onClick={() => onPick(x)}>
          <Poster template={x} className="h-6 w-10 shrink-0 rounded-sm object-cover" />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">{x.name}</span>
            <span className="truncate text-xs text-muted-foreground">{metaLine(t, x)}</span>
          </span>
        </DropdownMenuItem>
      ))}
      <DropdownMenuItem onClick={onAll}>
        <LayersIcon />
        {t.allTemplates}
      </DropdownMenuItem>
    </DropdownMenuGroup>
  );
}

/** The library: every template, a click opens it, « Utiliser » puts it in the composer. */
export function TemplatesDialog({ open, onOpenChange, onUse }: { open: boolean; onOpenChange: (open: boolean) => void; onUse: (t: VideoTemplate) => void }) {
  const t = useT(strings);
  const qc = useQueryClient();
  const templates = useVideoTemplates(open);
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = templates.find((x) => x.id === openId) ?? null;
  const remove = useMutation({
    mutationFn: (id: string) => deleteVideoTemplate(id),
    onSuccess: (_, id) => {
      qc.setQueryData<VideoTemplate[]>(videoTemplatesQuery.queryKey, (old) => old?.filter((x) => x.id !== id));
      setOpenId(null);
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setOpenId(null);
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        {opened ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-1">
                <Button variant="ghost" size="icon-sm" aria-label={t.back} onClick={() => setOpenId(null)} className="-ml-2 text-muted-foreground">
                  <ChevronLeftIcon />
                </Button>
                {opened.name}
              </DialogTitle>
              <DialogDescription>{t.after(opened.title ?? opened.sourceName)}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-5 sm:grid-cols-[1fr_18rem]">
              <div className="flex flex-col gap-2">
                <Poster template={opened} className="aspect-video w-full rounded-lg border object-cover" />
                <p className="text-xs text-muted-foreground">{metaLine(t, opened)}</p>
              </div>
              <div className="flex flex-col gap-2">
                <p className="text-sm text-muted-foreground">{t.changes}</p>
                {opened.variables.some((v) => v.variable) ? (
                  <ItemGroup className="gap-0 rounded-lg border">
                    {opened.variables
                      .filter((v) => v.variable)
                      .map((v) => (
                        <Item key={v.key} size="sm">
                          <ItemContent>
                            <ItemTitle>{v.label}</ItemTitle>
                          </ItemContent>
                          <ItemActions className="min-w-0 truncate text-sm text-muted-foreground">{v.value}</ItemActions>
                        </Item>
                      ))}
                  </ItemGroup>
                ) : (
                  <p className="text-sm text-muted-foreground">{t.noVariables}</p>
                )}
              </div>
            </div>
            <DialogFooter>
              {opened.canDelete && (
                <Button
                  variant="ghost"
                  className="mr-auto text-destructive"
                  onClick={async () => {
                    if (await confirmAction({ title: t.removeTitle(opened.name), description: t.removeBody, action: t.remove, destructive: true })) remove.mutate(opened.id);
                  }}
                >
                  {t.remove}
                </Button>
              )}
              <Button
                onClick={() => {
                  onUse(opened);
                  onOpenChange(false);
                  setOpenId(null);
                }}
              >
                {t.use}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t.templates}</DialogTitle>
            </DialogHeader>
            {templates.length ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {templates.map((x) => (
                  <button key={x.id} type="button" onClick={() => setOpenId(x.id)} className="flex flex-col gap-2 rounded-xl p-2 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
                    <Poster template={x} className="aspect-video w-full rounded-lg border object-cover" />
                    <span className="px-1">
                      <span className="block truncate text-sm font-medium">{x.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{metaLine(t, x)}</span>
                      <span className="block truncate text-xs text-muted-foreground">{t.after(x.title ?? x.sourceName)}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t.empty}</p>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

