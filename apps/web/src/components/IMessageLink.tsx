import { SettingTile } from "@/components/admin/ui";
import { ChatsIcon } from "@/components/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { confirmAction } from "@/lib/confirm";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ListCard, ListCardHeader, ListCardRows } from "@/components/list-card";
import { CardAction, CardContent, CardDescription, CardTitle } from "@/components/ui/card";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { defineMessages, useT } from "@/i18n";
import { common } from "@agora/core/i18n";
import { api } from "@/lib/api";
import { dividerLabel } from "@/lib/dates";

const messages = defineMessages({
  en: {
    title: "iMessage",
    help: (address: string) => `Write to your assistant from Messages on your iPhone, at ${address}. Its replies come back there.`,
    link: "Link iMessage",
    linkTitle: "Link your iPhone",
    linkHelp: "Scan this code with your iPhone's camera: Messages opens with the message ready, just send it. It works for 15 minutes.",
    orSend: (address: string) => `Or send this code to ${address}:`,
    codeFailed: "Couldn't create a code.",
    linked: (when: string) => `Linked ${when}`,
    unlink: "Unlink",
    unlinkTitle: "Unlink iMessage?",
    unlinkHelp: "Your messages from this number will no longer reach your assistant. The conversation stays in the app.",
    notLinked: "No number linked yet.",
  },
  fr: {
    title: "iMessage",
    help: (address: string) => `Écris à ton assistant depuis Messages sur ton iPhone, à ${address}. Ses réponses arrivent au même endroit.`,
    link: "Lier iMessage",
    linkTitle: "Lie ton iPhone",
    linkHelp: "Scanne ce code avec l'appareil photo de ton iPhone : Messages s'ouvre avec le message prêt, il n'y a plus qu'à l'envoyer. Il fonctionne 15 minutes.",
    orSend: (address: string) => `Ou envoie ce code à ${address} :`,
    codeFailed: "Impossible de créer un code.",
    linked: (when: string) => `Lié ${when.charAt(0).toLowerCase()}${when.slice(1)}`,
    unlink: "Délier",
    unlinkTitle: "Délier iMessage ?",
    unlinkHelp: "Tes messages depuis ce numéro n'arriveront plus à ton assistant. La conversation reste dans l'app.",
    notLinked: "Aucun numéro lié pour l'instant.",
  },
});

type State = { available: false } | { available: true; address: string; linked: { handle: string; linkedAt: string } | null };
type Code = { code: string; address: string; expiresAt: string };

const stateKey = ["imessage"];

/**
 * Settings › Mobile app › iMessage: links the person's number to the organization's iMessage address
 * (API imessage.ts). Hidden while the instance has no iMessage bridge.
 */
export function IMessageLink() {
  const t = useT(messages);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const state = useQuery({
    queryKey: stateKey,
    queryFn: () => api<State>("/me/imessage"),
    // While the code is shown, watch for the message that links the number.
    refetchInterval: open ? 2000 : false,
  });
  const linked = state.data?.available ? state.data.linked : null;
  // Closes as soon as the number shows up: the message arrived.
  if (open && linked) setOpen(false);
  const unlink = useMutation({
    mutationFn: () => api("/me/imessage", { method: "DELETE" }),
    onSettled: () => qc.invalidateQueries({ queryKey: stateKey }),
  });

  if (!state.data?.available) return null;
  const { address } = state.data;

  return (
    <ListCard>
      <ListCardHeader>
        <CardTitle>{t.title}</CardTitle>
        <CardDescription>{t.help(address)}</CardDescription>
        {!linked && (
          <CardAction>
            <Button size="sm" onClick={() => setOpen(true)}>
              {t.link}
            </Button>
          </CardAction>
        )}
      </ListCardHeader>
      {linked ? (
        <ListCardRows>
          <Item>
            <SettingTile>
              <ChatsIcon />
            </SettingTile>
            <ItemContent>
              <ItemTitle>{linked.handle}</ItemTitle>
              <ItemDescription>{t.linked(dividerLabel(new Date(linked.linkedAt)))}</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button
                variant="outline"
                size="sm"
                disabled={unlink.isPending}
                onClick={async () => {
                  if (await confirmAction({ title: t.unlinkTitle, description: t.unlinkHelp, action: t.unlink })) unlink.mutate();
                }}
              >
                {t.unlink}
              </Button>
            </ItemActions>
          </Item>
        </ListCardRows>
      ) : (
        <CardContent className="py-(--card-spacing)">
          <p className="text-sm text-muted-foreground">{t.notLinked}</p>
        </CardContent>
      )}
      <CodeDialog open={open} onClose={() => setOpen(false)} />
    </ListCard>
  );
}

function CodeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT(messages);
  const tc = useT(common);
  const code = useQuery({
    queryKey: ["imessage", "code"],
    queryFn: () => api<Code>("/me/imessage/code", { method: "POST" }),
    enabled: open,
    gcTime: 0,
    staleTime: Infinity,
    // A fresh code shortly before this one expires.
    refetchInterval: (q) => (q.state.data ? Math.max(1000, new Date(q.state.data.expiresAt).getTime() - Date.now() - 30_000) : false),
  });
  const url = code.data && smsUrl(code.data.address, code.data.code);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t.linkTitle}</DialogTitle>
          <DialogDescription>{t.linkHelp}</DialogDescription>
        </DialogHeader>
        <IMessageQr url={url || null} placeholder={code.isError ? t.codeFailed : tc.loading} />
        {code.data && (
          <div className="flex flex-col items-center gap-1 text-center">
            <p className="text-sm text-muted-foreground">{t.orSend(code.data.address)}</p>
            <p className="font-mono text-2xl font-semibold tracking-widest select-all">{code.data.code}</p>
          </div>
        )}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>{tc.close}</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Opens Messages to `address` with the code as the message (the iPhone's camera, or a tap on the phone). */
export const smsUrl = (address: string, code: string) => `sms:${address}&body=${encodeURIComponent(code)}`;

/** The QR code that opens Messages, dark on white in both themes: scanners read that best. */
export function IMessageQr({ url, placeholder }: { url: string | null; placeholder?: string }) {
  return (
    <div className="flex justify-center py-2">
      <div className="grid size-60 place-items-center rounded-xl bg-white p-4">
        {url ? <QRCodeSVG value={url} size={208} level="M" marginSize={0} /> : <span className="text-sm text-neutral-500">{placeholder}</span>}
      </div>
    </div>
  );
}
