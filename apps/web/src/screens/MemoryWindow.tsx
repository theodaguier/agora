import { WikiMemory } from "@/components/admin/WikiMemory";
import { useOrgTitle } from "@/lib/org";
import { defineMessages, useT } from "@/i18n";

const messages = defineMessages({
  en: { title: "Memory" },
  fr: { title: "Mémoire" },
});

/** `/memory`: memory (the second brain) alone in its browser tab, the graph filling the page under its header. */
export function MemoryWindow() {
  useOrgTitle(useT(messages).title);
  return (
    <main className="flex h-dvh flex-col bg-background">
      <WikiMemory />
    </main>
  );
}
