import { useAccountLocale } from "@/lib/org";
import { lazy, Suspense, useState, type CSSProperties } from "react";
import { Outlet, useLocation, useRouteContext } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { useEvents } from "@/lib/realtime";
import { ConfirmHost } from "@/components/ConfirmDialog";
import { ProfileSheet } from "@/components/ProfileSheet";
import { ImpersonationBar } from "@/components/ImpersonationBar";
import { useSettingsFromUrl, useSettingsRequested, useSettingsTab } from "@/lib/settings";
import { Shortcuts } from "@/components/Shortcuts";
import { AppSidebar, SIDEBAR_WIDTH } from "@/components/Sidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { WhatsNew } from "@/components/WhatsNew";
import { Workspace } from "@/components/Workspace";
import { readSize, useDesktop } from "@/lib/workspace";
import { MorningDigest } from "@/components/MorningDigest";
import { SimpleShell } from "@/components/SimpleShell";
import { isSimple } from "@agora/core";
import { useAppBadge } from "@/lib/native";

const Settings = lazy(() => import("@/components/Settings").then((m) => ({ default: m.Settings })));
const SettingsSidebar = lazy(() => import("@/components/Settings").then((m) => ({ default: m.SettingsSidebar })));
const SettingsMain = lazy(() => import("@/components/Settings").then((m) => ({ default: m.SettingsMain })));

/**
 * Desktop (Figma « Conversation »): the grey sidebar (its width dragged) beside the workspace; a
 * second tab or pane only shows its tab bar when there is one.
 * Mobile: the list is the home screen, the thread opens full screen.
 */
export function AppShell() {
  const atRoot = useLocation({ select: (l) => l.pathname === "/" });
  const { user } = useRouteContext({ from: "/app" });
  const desktop = useDesktop();
  const settingsRequested = useSettingsRequested();
  // Desktop, full interface: the settings take over the sidebar and the main panel (Linear's way).
  const settingsTab = useSettingsTab();
  const settingsTakeover = desktop && !isSimple(user) && settingsTab !== null;
  const [sidebarWidth, setSidebarWidth] = useState(() => readSize("sidebar", SIDEBAR_WIDTH));
  useEvents(user.id);
  useAppBadge();
  useAccountLocale(user.locale);
  useSettingsFromUrl();
  const overlays = (
    <>
      {/* On a phone, and in the simple interface (no sidebar to take over): a full-screen page. */}
      {settingsRequested && (!desktop || isSimple(user)) && <Suspense fallback={null}><Settings /></Suspense>}
      <ProfileSheet />
      <ConfirmHost />
      <ImpersonationBar />
      <Shortcuts />
      <WhatsNew />
      {/* After WhatsNew: waits for the changelog to be closed. */}
      <MorningDigest />
    </>
  );
  // One chat and its history, without the workspace's tabs and sections (components/SimpleShell).
  if (isSimple(user)) return <SimpleShell overlays={overlays} />;
  return (
    <SidebarProvider
      defaultOpen={!document.cookie.includes("sidebar_state=false")}
      style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}
      className="h-dvh min-h-0 overflow-hidden"
    >
      {desktop ? (
        // Figma « Boîte de réception · 1440 »: the sidebar on the app's ground, the work in a panel set 8 px in.
        <div className="flex min-w-0 flex-1 bg-sidebar">
          {settingsTakeover ? (
            <Suspense fallback={<div className="w-60 shrink-0" />}>
              <SettingsSidebar />
            </Suspense>
          ) : (
            <AppSidebar width={sidebarWidth} onWidthChange={setSidebarWidth} />
          )}
          {/* first: the sidebar folded away, the panel moves down out from under the traffic lights. */}
          <main className="my-2 mr-2 flex min-w-0 flex-1 overflow-hidden rounded-lg border bg-background desktop-app:first:mt-12">
            {/* The workspace stays mounted under the settings: its tabs, drafts and scroll are there on the way back. */}
            <div className={cn("flex min-w-0 flex-1", settingsTakeover && "hidden")}>
              <Workspace />
            </div>
            {settingsTakeover && (
              <Suspense fallback={null}>
                <SettingsMain />
              </Suspense>
            )}
          </main>
        </div>
      ) : (
        <>
          <AppSidebar width={sidebarWidth} onWidthChange={setSidebarWidth} />
          <SidebarInset className={cn("min-w-0", atRoot && "max-md:hidden")}>
            <Outlet />
          </SidebarInset>
        </>
      )}
      {overlays}
    </SidebarProvider>
  );
}
