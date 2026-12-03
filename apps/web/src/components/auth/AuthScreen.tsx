import type { ReactNode } from "react";
import { OrgLogo } from "@/components/OrgLogo";
import { cn } from "@/lib/utils";

/**
 * Figma « Agora v3 · connexion, premiers pas, nouvel agent », Accès: the panel set in on the app's ground,
 * a 400 px column in it (header, a card of field rows, the button, the links).
 */
export function AuthScreen({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh bg-sidebar p-2 desktop-app:pt-12">
      <main className="flex min-w-0 flex-1 justify-center rounded-lg border bg-background px-4 py-16 md:pt-36">
        <div className="flex w-full max-w-100 flex-col gap-7">{children}</div>
      </main>
    </div>
  );
}

/** The organization's logo (or another figure), the title, one or two lines under it. */
export function AuthHeader({ media, title, text }: { media?: ReactNode; title: ReactNode; text?: ReactNode }) {
  return (
    <header className="flex items-center gap-4">
      {media ?? <OrgLogo className="size-12" />}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h1 className="text-title font-semibold">{title}</h1>
        {text && <p className="text-ui text-pretty text-muted-foreground">{text}</p>}
      </div>
    </header>
  );
}

/** The full-width button, then the ways out (one centred, two at both ends). */
export function AuthActions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-4", className)}>{children}</div>;
}

export function AuthLinks({ children, split }: { children: ReactNode; split?: boolean }) {
  return <div className={cn("flex flex-wrap gap-x-4", split ? "justify-between" : "justify-center")}>{children}</div>;
}
