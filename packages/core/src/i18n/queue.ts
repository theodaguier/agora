import { defineMessages } from "./define";

/** Messages written while an agent works, waiting at the top of the composer (a conversation's bot, a code session). */
export const queue = defineMessages({
  en: {
    title: "Sent when the agent is done",
    edit: "Edit",
    sendNow: "Send now",
    remove: "Remove",
    more: "More",
    files: (n: number) => (n === 1 ? "1 file" : `${n} files`),
  },
  fr: {
    title: "Partira quand l'agent aura fini",
    edit: "Modifier",
    sendNow: "Envoyer maintenant",
    remove: "Retirer",
    more: "Plus",
    files: (n: number) => (n === 1 ? "1 fichier" : `${n} fichiers`),
  },
});
