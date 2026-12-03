import { Discussions } from "@/screens/Discussions";

/**
 * /new (the Discussions' « + », the shortcut, the sidebar's menu): the Discussions page with a new
 * discussion open on the right, whose composer picks the bot or colleague (Figma « nouvelle discussion »).
 */
export function NewChat() {
  return <Discussions compose />;
}
