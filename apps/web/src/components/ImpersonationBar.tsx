import { useMutation } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { PersonAvatar } from "@/components/ConversationAvatar";
import { Button } from "@/components/ui/button";
import { defineMessages, useT } from "@/i18n";
import { authClient } from "@/lib/auth";

const messages = defineMessages({
  en: {
    viewing: (name: string) => `You're signed in as ${name}`,
    back: "Back to my account",
  },
  fr: {
    viewing: (name: string) => `Tu es connecté en tant que ${name}`,
    back: "Revenir à mon compte",
  },
});

/**
 * An admin seeing the app as a colleague (Settings › Users › « Sign in as », Better Auth
 * impersonation, one hour at most): who they are, and the way back to the Users settings.
 */
export function ImpersonationBar() {
  const t = useT(messages);
  const { user, impersonatedBy } = useRouteContext({ from: "/app" });
  const stop = useMutation({
    mutationFn: async () => {
      const { error } = await authClient.admin.stopImpersonating();
      if (error) throw new Error(error.message);
    },
    onSuccess: () => window.location.assign("/?settings=users"),
  });
  if (!impersonatedBy) return null;
  return (
    <div role="status" className="fixed inset-x-0 bottom-4 z-50 flex justify-center px-4 pointer-events-none">
      <div className="pointer-events-auto flex items-center gap-3 rounded-full border bg-popover py-1.5 pr-1.5 pl-2 text-sm text-popover-foreground shadow-lg">
        <PersonAvatar person={{ id: user.id, name: user.name, image: user.image ?? null }} className="size-6" />
        <span className="truncate">{t.viewing(user.name)}</span>
        <Button size="sm" disabled={stop.isPending} onClick={() => stop.mutate()}>
          {t.back}
        </Button>
      </div>
    </div>
  );
}
