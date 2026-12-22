import { LocaleProvider } from '@console/i18n'
import { useI18n } from '../console-ui/src/i18n'
import { ConsoleUiLocale } from '@console/i18n/console-ui-locale'
// Component styles first: the Console's own Tailwind build (style.css) comes after and wins within a layer.
import "@zhin.js/console-ui/styles.css";
import "./style.css";
import "../console-ui/src/fonts.css";
import * as React from "react";
import * as ReactJsxDevRuntime from "react/jsx-dev-runtime";
import * as ReactJsxRuntime from "react/jsx-runtime";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";
import * as ReactRouterDOM from "react-router-dom";
import {
  CONSOLE_HOST_REACT_NAMESPACE_KEY,
  CONSOLE_SHARED_MODULES_KEY,
} from "@zhin.js/contract";
import { ConsoleClientProvider, useConsoleTransport } from "@zhin.js/client";
import { app, getConsoleClient } from "@console/utils/console-client";
import { resetConsoleRuntime } from "@console/utils/console-runtime";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { getRouterBasename } from "./pagesBase";
import { registerBuiltinConsolePages } from "@console/registerBuiltinShell";
import { initializeTheme } from "@console/theme";
import LoginPage from "@console/pages/login";
import { lazyPage } from "@console/lazy-page";
import { preloadRoute, startLinkPreload, stripBasename } from "@console/route-preload";
import { ensureConsoleUiShared } from "@console/bootstrap/console-ui-shared-module";
import { PageErrorBoundary } from "@console/components/page-error-boundary";
import { Toaster, TooltipProvider } from "@zhin.js/console-ui";
import { ConsoleSessionGate } from "@console/components/console-session-gate";
import { ToastProvider, useToast } from "@console/components/toast";
import { runQueryPrefillMiddleware, takeLoginLink, type InitialSession } from "./middleware/queryPrefill";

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
sharedModules.set("react-router", ReactRouterDOM);
sharedModules.set("react-router-dom", ReactRouterDOM);
// Plugin pages import @zhin.js/console-ui through the host proxy and get this very instance (ADR 0063 D3);
// loadConsoleEntries registers it (and its version, for the proxy's peer-range check) right before the
// first plugin entry loads, so the whole library stays off the sign-in page (ensureConsoleUiShared).
(globalThis as Record<string, unknown>)[CONSOLE_SHARED_MODULES_KEY] = sharedModules;

registerBuiltinConsolePages();

// Removes `#token=` (and a rejected `?token=`) from the address bar before anything else.
const loginLink = takeLoginLink();
const initialSession: InitialSession = runQueryPrefillMiddleware(loginLink);

// The signed-in shell (layout, routes, plugin-entry loading) loads after sign-in, off the first screen
// (#64 `first-screen-console-ui-namespace`). lazyPage retries a chunk that failed to load (e.g. replaced
// by a deploy while the sign-in page was open) when the error boundary's 「重试当前页面」 is pressed.
const ConsoleWebHost = lazyPage(async () => {
  const { ConsoleWebHost: Shell } = await import("./host/ConsoleWebHost");
  return { default: Shell };
});

// Signed in already: download the shell, the library shared with plugin pages and the page in the address
// bar together, while `/auth/me` and `/entries` are read, instead of one after the other.
if (initialSession.authed) {
  void ConsoleWebHost.preload();
  void ensureConsoleUiShared().catch(() => undefined); // loadConsoleEntries tries again and reports it
  const pathname = stripBasename(window.location.pathname, getRouterBasename());
  if (pathname !== null) preloadRoute(app.getRoutes(), pathname);
}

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
      <LoginPage onSuccess={handleLogin} initialApiBase={loginApiBase}
        initialToken={linkToken} initialTicket={linkTicket} onInitialTokenConsumed={consumeLinkToken}
        queryTokenRejected={initialSession.queryTokenRejected} />
    );
  }

  // `/auth/me` decides between the setup wizard and the shell, and feeds navigation permissions.
  return <ConsoleSessionGate><ConsoleShell /></ConsoleSessionGate>;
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
          {/* The library's Toaster (console-ui 1.3.0): `useToast()` from @zhin.js/console-ui shows its
              one-line toasts here, for plugin pages and the shell alike. The Console's own titled
              notices (errors stay until dismissed) keep their ToastProvider. */}
          <Toaster>
            <ToastProvider>
              <RouterProvider router={router} />
            </ToastProvider>
          </Toaster>
        </TooltipProvider>
      </ConsoleUiLocale>
    </LocaleProvider>
  </React.StrictMode>,
);
