import { QueryClient } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Outlet, redirect } from "@tanstack/react-router";
import { api, ApiError } from "./lib/api";
import { RouteError, RouteNotFound, RoutePending } from "./components/RouteStates";
import { authClient } from "./lib/auth";
import { Login } from "./screens/Login";
import { orgQuery, setupQuery, useOrgLocale } from "./lib/org";
import { mutationCache } from "./lib/feedback";

const AppShell = lazyRouteComponent(() => import("./components/AppShell"), "AppShell");
const ForgotPassword = lazyRouteComponent(() => import("./screens/ForgotPassword"), "ForgotPassword");
const Invite = lazyRouteComponent(() => import("./screens/Invite"), "Invite");
const ResetPassword = lazyRouteComponent(() => import("./screens/ResetPassword"), "ResetPassword");
const IMessageInvite = lazyRouteComponent(() => import("./screens/IMessageInvite"), "IMessageInvite");
const AppLink = lazyRouteComponent(() => import("./screens/AppLink"), "AppLink");
const NewChat = lazyRouteComponent(() => import("./screens/NewChat"), "NewChat");
const Conversation = lazyRouteComponent(() => import("./screens/Conversation"), "Conversation");
const CodeSessionRoute = lazyRouteComponent(() => import("./screens/ConversationTabs"), "CodeSessionRoute");
const PreviewRoute = lazyRouteComponent(() => import("./screens/ConversationTabs"), "PreviewRoute");
const ScreenRoute = lazyRouteComponent(() => import("./screens/ConversationTabs"), "ScreenRoute");
const Welcome = lazyRouteComponent(() => import("./screens/Welcome"), "Welcome");
const Setup = lazyRouteComponent(() => import("./screens/Setup"), "Setup");
const Tasks = lazyRouteComponent(() => import("./screens/Tasks"), "Tasks");
const Home = lazyRouteComponent(() => import("./screens/Home"), "Home");
const Discussions = lazyRouteComponent(() => import("./screens/Discussions"), "Discussions");
const Agents = lazyRouteComponent(() => import("./screens/Agents"), "Agents");
const TwoFactorRequired = lazyRouteComponent(() => import("./screens/TwoFactorRequired"), "TwoFactorRequired");
const MemoryWindow = lazyRouteComponent(() => import("./screens/MemoryWindow"), "MemoryWindow");
const Sessions = lazyRouteComponent(() => import("./screens/Sessions"), "Sessions");
const Artifacts = lazyRouteComponent(() => import("./screens/Artifacts"), "Artifacts");
const ArtifactRoute = lazyRouteComponent(() => import("./screens/ConversationTabs"), "ArtifactRoute");
const ProjectPage = lazyRouteComponent(() => import("./screens/ProjectPage"), "ProjectPage");

export const queryClient = new QueryClient({
  mutationCache,
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: true,
      // The server answered (Hermes down, 404…): asking again gives the same answer, so the screen shows it
      // at once. Only a lost connection is retried, once.
      retry: (count, error) => !(error instanceof ApiError) && count < 1,
    },
  },
});

const rootRoute = createRootRoute({ component: Root });

/** Signed out, the interface follows the organization's language until this browser has one. */
function Root() {
  useOrgLocale();
  return <Outlet />;
}

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  beforeLoad: async () => {
    // Fresh instance: nobody can sign in yet, so the admin account is created first.
    if ((await queryClient.fetchQuery(setupQuery)).needed) throw redirect({ to: "/setup" });
    const { data } = await authClient.getSession();
    if (data) throw redirect({ to: "/" });
  },
  component: Login,
});

/** First-run wizard (public while no account exists, then admin-only). */
const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/setup",
  beforeLoad: async () => {
    const status = await queryClient.fetchQuery(setupQuery);
    if (status.needed) return;
    const { data } = await authClient.getSession();
    if (!data) throw redirect({ to: "/login" });
    if (status.completed || data.user.role !== "admin") throw redirect({ to: "/" });
  },
  component: Setup,
});

/** Invitation link received by email: public, the token is enough. */
const inviteRoute = createRoute({ getParentRoute: () => rootRoute, path: "/invite/$token", component: Invite });

/** Password recovery: public, the reset link received by email carries the token. */
const forgotPasswordRoute = createRoute({ getParentRoute: () => rootRoute, path: "/forgot-password", component: ForgotPassword });
const resetPasswordRoute = createRoute({ getParentRoute: () => rootRoute, path: "/reset-password/$token", component: ResetPassword });
/** iMessage link sent by an admin: public, the address and code ride in the fragment (API imessageShareLink). */
const imessageInviteRoute = createRoute({ getParentRoute: () => rootRoute, path: "/imessage", component: IMessageInvite });
/** A link to the app in an iMessage reply: public, the signed token opens a session as it loads (API app-links.ts). */
const appLinkRoute = createRoute({ getParentRoute: () => rootRoute, path: "/o/$token", component: AppLink });

/** Two-step verification required by the organization and not yet on for this account. */
const twoFactorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/two-factor",
  beforeLoad: async () => {
    const { data } = await authClient.getSession();
    if (!data) throw redirect({ to: "/login" });
    if (data.user.twoFactorEnabled || !(await queryClient.fetchQuery({ ...orgQuery, staleTime: 0 })).requireTwoFactor) throw redirect({ to: "/" });
  },
  component: TwoFactorRequired,
});

const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app",
  beforeLoad: async () => {
    const { data } = await authClient.getSession();
    const status = await queryClient.fetchQuery(setupQuery);
    if (!data) throw redirect({ to: status.needed ? "/setup" : "/login" });
    // Setup started but not finished: the admin resumes the wizard.
    if (!status.completed && data.user.role === "admin") throw redirect({ to: "/setup" });
    // An admin seeing the app as someone else (impersonation) already passed their own second step.
    const impersonatedBy = data.session.impersonatedBy ?? null;
    if (!impersonatedBy && !data.user.twoFactorEnabled && (await queryClient.fetchQuery(orgQuery)).requireTwoFactor) throw redirect({ to: "/two-factor" });
    return { user: data.user, impersonatedBy };
  },
  component: AppShell,
});
const homeRoute = createRoute({ getParentRoute: () => appRoute, path: "/", component: Welcome });
const newChatRoute = createRoute({ getParentRoute: () => appRoute, path: "/new", component: NewChat });
const tasksRoute = createRoute({ getParentRoute: () => appRoute, path: "/tasks", component: Tasks });
const sessionsRoute = createRoute({ getParentRoute: () => appRoute, path: "/sessions", component: Sessions });
const artifactsRoute = createRoute({ getParentRoute: () => appRoute, path: "/artifacts", component: Artifacts });
const artifactRoute = createRoute({ getParentRoute: () => appRoute, path: "/artifacts/$artifactId", component: ArtifactRoute });
const accueilRoute = createRoute({ getParentRoute: () => appRoute, path: "/home", component: Home });
/** The Accueil replaced the inbox (2026-12): its old links, push notifications included, land there. */
const inboxRoute = createRoute({ getParentRoute: () => appRoute, path: "/inbox", beforeLoad: () => { throw redirect({ to: "/home" }); } });
const discussionsRoute = createRoute({ getParentRoute: () => appRoute, path: "/discussions", component: Discussions });
const agentsRoute = createRoute({ getParentRoute: () => appRoute, path: "/agents", component: Agents });
/** A project's page (overview, discussions, sessions, data, activity); `?tab=` opens one of them. */
export const PROJECT_TABS = ["overview", "settings", "discussions", "sessions", "data", "activity"] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];
const projectRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/p/$projectId",
  validateSearch: (search: Record<string, unknown>): { tab?: ProjectTab } =>
    PROJECT_TABS.includes(search.tab as ProjectTab) && search.tab !== "overview" ? { tab: search.tab as ProjectTab } : {},
  component: ProjectPage,
});
/** `?m=<messageId>`: opens the conversation on that message (from the inbox). */
const conversationRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/c/$conversationId",
  validateSearch: (search: Record<string, unknown>): { m?: string } => (typeof search.m === "string" ? { m: search.m } : {}),
  component: Conversation,
});
/** A conversation's screen, Claude Code session and HTML mockup, each at a URL of its own (a workspace tab on desktop). */
const screenRoute = createRoute({ getParentRoute: () => appRoute, path: "/c/$conversationId/screen", component: ScreenRoute });
const codeSessionRoute = createRoute({ getParentRoute: () => appRoute, path: "/c/$conversationId/code/$sessionId", component: CodeSessionRoute });
const previewRoute = createRoute({ getParentRoute: () => appRoute, path: "/c/$conversationId/preview/$previewKey", component: PreviewRoute });
/** Legacy URL of a thread with a bot: opens (or creates) the direct conversation. */
const agentRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/a/$agentId",
  beforeLoad: async ({ params }) => {
    const { id } = await api<{ id: string }>("/conversations/direct", { method: "POST", body: JSON.stringify({ agentId: params.agentId }) });
    throw redirect({ to: "/c/$conversationId", params: { conversationId: id }, replace: true });
  },
});
/** Second brain graph alone, opened in a new browser tab from the Memory settings (admins only, no app shell). */
const memoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/memory",
  beforeLoad: async () => {
    const { data } = await authClient.getSession();
    if (!data) throw redirect({ to: "/login" });
    if (data.user.role !== "admin") throw redirect({ to: "/" });
  },
  component: MemoryWindow,
});
const routeTree = rootRoute.addChildren([loginRoute, setupRoute, twoFactorRoute, inviteRoute, forgotPasswordRoute, resetPasswordRoute, imessageInviteRoute, appLinkRoute, memoryRoute, appRoute.addChildren([homeRoute, newChatRoute, tasksRoute, sessionsRoute, artifactsRoute, artifactRoute, accueilRoute, inboxRoute, discussionsRoute, agentsRoute, projectRoute, conversationRoute, screenRoute, codeSessionRoute, previewRoute, agentRoute])]);

export const router = createRouter({ routeTree, defaultPendingComponent: RoutePending, defaultErrorComponent: RouteError, defaultNotFoundComponent: RouteNotFound });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
