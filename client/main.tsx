// Component styles first: the Console's own Tailwind build (style.css) comes after and wins within a layer.
// All before ./early: the styles of the components it reaches must come after these.
import "@zhin.js/ui/styles.css";
import "./style.css";
import "../console-ui/src/fonts.css";
// First: it asks the Host and starts the downloads before the imports below run.
import { initialSession, startsAtHome } from "./early";
import { LocaleProvider } from '@console/i18n'
import { useI18n } from '../console-ui/src/i18n'
import { readLocale } from '@console/i18n/locale.mjs'
import { ConsoleUiLocale } from '@console/i18n/console-ui-locale'
import * as React from "react";
import * as ReactJsxDevRuntime from "react/jsx-dev-runtime";
import * as ReactJsxRuntime from "react/jsx-runtime";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";
import {
  CONSOLE_HOST_REACT_NAMESPACE_KEY,
  CONSOLE_SHARED_MODULES_KEY,
} from "@zhin.js/console/entries";
import { ConsoleClientProvider, useConsoleTransport } from "@zhin.js/client";
import { app, getConsoleClient } from "@console/utils/console-client";
import { resetConsoleRuntime } from "@console/utils/console-runtime";
import { RouterProvider } from "react-router";
import { createBrowserRouter } from "react-router-dom";
import { getRouterBasename } from "./pagesBase";
import { CONSOLE_SHELL_PATH, normalizeShellBase } from "./paths";
import { consoleEntryFromAnswer } from "@console/bootstrap/default-entry.mjs";
import { peekStartedEntries } from "@console/bootstrap/entries-request";
import { captureApiRequestContext } from "@console/utils/auth";
import { registerBuiltinConsolePages } from "@console/registerBuiltinShell";
import { initializeTheme } from "@console/theme";
import type { LoginPageProps } from "@console/pages/login";
import { lazyPage } from "@console/lazy-page";
import { preloadRoute, startLinkPreload, stripBasename } from "@console/route-preload";
import { PageErrorBoundary } from "@console/components/page-error-boundary";
import { Toaster, TooltipProvider } from "@zhin.js/ui";
import { ConsoleSessionGate } from "@console/components/console-session-gate";
import { ToastProvider, useToast } from "@console/components/toast";

initializeTheme();

const consoleHostReactNamespace = Object.assign(
  Object.create(null),
  React,
  ReactJsxRuntime,
  ReactJsxDevRuntime,
);
(globalThis as Record<string, unknown>)[CONSOLE_HOST_REACT_NAMESPACE_KEY] =
  consoleHostReactNamespace;

const sharedModules = new Map<string, unknown>();
sharedModules.set("react", React);
sharedModules.set("react/jsx-runtime", ReactJsxRuntime);
sharedModules.set("react/jsx-dev-runtime", ReactJsxDevRuntime);
sharedModules.set("react-dom", ReactDOM);
sharedModules.set("react-dom/client", ReactDOMClient);
// Plugin pages import @zhin.js/ui and react-router(-dom) through the host proxy and get these very
// instances (ADR 0063 D3); loadConsoleEntries registers them (and the library's version, for the proxy's
// peer-range check) right before the first plugin entry loads, so neither is whole on the sign-in page
// (ensureConsoleUiShared).
(globalThis as Record<string, unknown>)[CONSOLE_SHARED_MODULES_KEY] = sharedModules;

registerBuiltinConsolePages();

// The signed-in shell (layout, routes, plugin-entry loading) loads after sign-in, off the first screen
// (#64 `first-screen-console-ui-namespace`). lazyPage retries a chunk that failed to load (e.g. replaced
// by a deploy while the sign-in page was open) when the error boundary's 「重试当前页面」 is pressed.
const ConsoleWebHost = lazyPage(async () => {
  const { ConsoleWebHost: Shell } = await import("./host/ConsoleWebHost");
  return { default: Shell };
});

const LoginPage = lazyPage<LoginPageProps>(() => import("@console/pages/login"));

/** Downloads the signed-in shell and the page in the address bar (首页 for the site's root). */
async function prepareShell(): Promise<void> {
  const pathname = stripBasename(window.location.pathname, getRouterBasename());
  await Promise.all([
    ConsoleWebHost.preload(),
    pathname === null ? undefined : preloadRoute(app.getRoutes(), pathname === "/" ? "/dashboard" : pathname),
  ]);
}

/** The permissions are known: what 首页 reads can be asked for, before the shell and the page render. */
function startHomeReads(): void {
  if (!startsAtHome()) return;
  const { apiBase, token } = captureApiRequestContext();
  homeReads = import("@console/pages/dashboard").then((page) => {
    const now = captureApiRequestContext();
    // Not after a sign-out meanwhile.
    if (now.apiBase === apiBase && now.token === token) return page.startHomeReads(readLocale(localStorage));
  }).catch(() => undefined);
}
let homeReads: Promise<unknown> | null = null;

/** How long the shell waits for the last answers of 首页: rendering the page twice takes longer on a slow device. */
const HOME_READS_WAIT_MS = 150;

/**
 * The shell is about to render for the first time. At the site's root, go to 首页 now if the Host's plugins do
 * not change the start page: the shell then need not wait for them.
 */
async function openStartPage(): Promise<void> {
  const answer = peekStartedEntries();
  if (stripBasename(window.location.pathname, getRouterBasename()) === "/") {
    const home = answer && consoleEntryFromAnswer(app.getRoutes(), answer);
    // The plugins' code decides: the shell loads it, so nothing here may hold it up.
    if (!home) return;
    void router.navigate(`${normalizeShellBase(CONSOLE_SHELL_PATH)}${home}`, { replace: true });
  }
  if (homeReads) await Promise.race([homeReads, new Promise((resolve) => setTimeout(resolve, HOME_READS_WAIT_MS))]);
}

// Signed in already: ./early started the shell and 首页; any other page in the address bar is known now that
// the routes are registered.
void (initialSession.authed ? prepareShell() : LoginPage.preload());

function ConsoleConnection() {
  useConsoleTransport();
  return (
    <PageErrorBoundary>
      <ConsoleWebHost />
    </PageErrorBoundary>
  );
}

function ConsoleShell() {
  // The shell only mounts while signed in; a 401 unmounts it, so each mount sees the session's client.
  const [client] = React.useState(getConsoleClient);
  return (
    <ConsoleClientProvider client={client}>
      <ConsoleConnection />
    </ConsoleClientProvider>
  );
}

function App() {
  const i18n = useI18n()
  const [authed, setAuthed] = React.useState(initialSession.authed);
  const loginApiBase = initialSession.loginApiBase;
  // Used for one sign-in attempt only; a later sign-out must not retry the link token.
  const [linkToken, setLinkToken] = React.useState(initialSession.loginToken);
  const [linkTicket, setLinkTicket] = React.useState(initialSession.loginTicket);
  const handleLogin = React.useCallback(() => {
    // The login page already showed the `?token=` notice; do not repeat it as a toast or after a sign-out.
    initialSession.queryTokenRejected = false;
    setAuthed(true);
  }, []);
  const consumeLinkToken = React.useCallback(() => {
    initialSession.loginToken = null;
    initialSession.loginTicket = null;
    setLinkToken(null);
    setLinkTicket(null);
  }, []);
  const toast = useToast();

  // Signed in already: the login page cannot show why a `?token=` was ignored, so say it here once.
  React.useEffect(() => {
    if (!authed || !initialSession.queryTokenRejected) return;
    initialSession.queryTokenRejected = false;
    toast.warning(i18n.t("token 不能放在 ? 参数里：它已从地址栏移除且未被使用。"));
  }, [authed, toast, i18n]);

  React.useEffect(() => authed ? startLinkPreload(() => app.getRoutes(), getRouterBasename()) : undefined, [authed]);

  React.useEffect(() => {
    const onAuthRequired = () => {
      resetConsoleRuntime();
      setAuthed(false);
    };
    window.addEventListener("zhin:auth-required", onAuthRequired);
    return () => window.removeEventListener("zhin:auth-required", onAuthRequired);
  }, []);

  if (!authed) {
    return (
      <PageErrorBoundary>
        <LoginPage onSuccess={handleLogin} initialApiBase={loginApiBase}
          initialToken={linkToken} initialTicket={linkTicket} onInitialTokenConsumed={consumeLinkToken}
          queryTokenRejected={initialSession.queryTokenRejected} />
      </PageErrorBoundary>
    );
  }

  // `/auth/me` decides between the setup wizard and the shell, and feeds navigation permissions.
  return <ConsoleSessionGate prepare={prepareShell} onSession={startHomeReads} onReady={openStartPage}><ConsoleShell /></ConsoleSessionGate>;
}

// A data router, so pages can use `useBlocker` (unsaved-changes guard covers back/forward and navigate()).
// The shell's own <Routes> render as descendants of this catch-all route.
const router = createBrowserRouter([{ path: "*", element: <App /> }], {
  basename: getRouterBasename(),
});

ReactDOMClient.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <LocaleProvider>
      <ConsoleUiLocale>
        <TooltipProvider>
          {/* The library's Toaster (console-ui 1.3.0): `useToast()` from @zhin.js/ui shows its
              one-line toasts here, for plugin pages and the shell alike. The Console's own titled
              notices (errors stay until dismissed) keep their ToastProvider. */}
          <Toaster>
            <ToastProvider>
              {/* react-router-dom's RouterProvider only adds flushSync, but its file brings the router's server half. */}
              <RouterProvider router={router} flushSync={(update) => { ReactDOM.flushSync(update); return undefined; }} />
            </ToastProvider>
          </Toaster>
        </TooltipProvider>
      </ConsoleUiLocale>
    </LocaleProvider>
  </React.StrictMode>,
);
