import { useI18n } from '../../console-ui/src/i18n'
import * as React from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { dropAhead } from "@console/bootstrap/ahead";
import { loadPluginPages } from "@console/bootstrap/entries-request";
import { ConsoleView } from "../console-app/ConsoleView";
import { useConsoleRouteElements } from "../console-app/ConsoleRoutes";
import { app } from "@console/utils/console-client";
import { startInboxCachePruning } from "@console/utils/inbox-cache";
import { StatusState } from "@console/components/StatusState";
import NotFoundPage from "@console/pages/not-found";
import { resolveConsoleEntry } from "@console/bootstrap/default-entry.mjs";
import { stripBasename } from "@console/route-preload";
import { getRouterBasename } from "../pagesBase";
import { CONSOLE_SHELL_PATH, CONSOLE_UI_LEGACY_PREFIX, normalizeShellBase } from "../paths";

const shellBase = normalizeShellBase(CONSOLE_SHELL_PATH);
const shellRoutePath = shellBase ? `${shellBase}/*` : "/*";
const legacyApiPrefix = normalizeShellBase(CONSOLE_UI_LEGACY_PREFIX);

/** 旧链接：/console/dashboard → /dashboard（独立站点）或保留 /console 前缀（与 Host 同路径部署时） */
function LegacyConsoleRedirect({ defaultHomePath }: { defaultHomePath: string }) {
  const { pathname } = useLocation();
  const rest =
    legacyApiPrefix && pathname.startsWith(`${legacyApiPrefix}/`)
      ? pathname.slice(legacyApiPrefix.length) || defaultHomePath
      : pathname.replace(/^\/console\/?/, "/") || defaultHomePath;
  return <Navigate to={rest.startsWith("/") ? rest : `/${rest}`} replace />;
}

function ShellLoading() {
  const i18n = useI18n()
  return (
    <div className="flex items-center justify-center h-screen bg-background">
      <div className="text-center">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-2 border-muted-foreground border-t-foreground" />
        <p className="mt-3 text-sm text-muted-foreground">{i18n.t("加载中…")}</p>
      </div>
    </div>
  );
}

/** The address the Console is at, inside the shell ("/" for its root); null outside of it. */
function startPath(): string | null {
  const pathname = stripBasename(window.location.pathname, getRouterBasename());
  return pathname === null ? null : stripBasename(pathname, shellBase);
}

/** A page of the Console itself at a fixed address (not a redirect, nor an address plugins fill in). */
function isBuiltinPage(path: string | null): boolean {
  const element = app.getRoutes().find((route) => route.path === path)?.element;
  return React.isValidElement(element) && typeof element.type === "function" && "preload" in element.type;
}

/** Runs `task` once the screen being rendered has been painted (soon, too, in a tab that is not painted). */
function afterPaint(task: () => void): () => void {
  let pending = true;
  const run = () => { if (pending) { pending = false; task(); } };
  const timer = setTimeout(run, 500);
  const frame = requestAnimationFrame(() => setTimeout(run));
  return () => { pending = false; clearTimeout(timer); cancelAnimationFrame(frame); };
}

export function ConsoleWebHost() {
  const navigate = useNavigate();
  const [entriesLoaded, setEntriesLoaded] = React.useState(false);
  // Plugins add pages, and with them the Console's start page; a built-in page needs neither to show.
  const [ready, setReady] = React.useState(() => isBuiltinPage(startPath()));
  const registeredRoutes = useConsoleRouteElements();
  const defaultHomePath = `${shellBase}${resolveConsoleEntry(app.getRoutes())}`;

  React.useEffect(() => {
    // Signed out while the entries were loading: the address and the start page are the next session's.
    let active = true;
    const load = () => loadPluginPages()
      .then(async () => {
        if (!active) return;
        // The start page is known only now. Going there before the shell shows saves rendering it twice.
        if (startPath() === "/") {
          const entry = resolveConsoleEntry(app.getRoutes());
          // 首页 opened later must read anew.
          if (entry !== "/dashboard") dropAhead();
          await navigate(`${shellBase}${entry}`, { replace: true });
        }
        React.startTransition(() => { setReady(true); setEntriesLoaded(true); });
      })
      .catch((e) => {
        console.error("[console] Entry load error:", e);
        setReady(true);
        setEntriesLoaded(true);
      });
    // A page that needs no plugin shows first; evaluating theirs would hold it up.
    const cancel = ready ? afterPaint(load) : void load();
    return () => { active = false; cancel?.(); };
  }, []);

  React.useEffect(() => startInboxCachePruning(), []);

  if (!ready) return <ShellLoading />;

  return (
    <Routes>
      {legacyApiPrefix ? (
        <>
          <Route path={legacyApiPrefix} element={<Navigate to={defaultHomePath} replace />} />
          <Route path={`${legacyApiPrefix}/*`} element={<LegacyConsoleRedirect defaultHomePath={defaultHomePath} />} />
        </>
      ) : null}
      <Route path={shellRoutePath} element={<ConsoleView />}>
        <Route index element={<Navigate to={defaultHomePath} replace />} />
        {registeredRoutes}
        <Route path="*" element={entriesLoaded ? <NotFoundPage homePath={defaultHomePath} /> : <StatusState kind="loading" />} />
      </Route>
      <Route path="*" element={<Navigate to={defaultHomePath} replace />} />
    </Routes>
  );
}
