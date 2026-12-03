import icon from "../src-tauri/icons/128x128@2x.png";
import { cn } from "@/lib/utils";

/**
 * Stands in for the web app's OrgLogo on the connect page (vite.config.ts, tsconfig.json): no Agora is
 * chosen yet, so there is no organization to show, only the app itself: its icon. The real OrgLogo
 * would also bring the whole web app along (its avatar reads the live agent state).
 */
export function OrgLogo({ className }: { className?: string }) {
  return <img src={icon} alt="" className={cn("size-14 scale-125", className)} />;
}
