import { useI18n } from '../../console-ui/src/i18n'
import * as React from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { loadConsoleEntries } from "../bootstrap/loadConsoleEntries";
import { ConsoleView } from "../console-app/ConsoleView";
import { useConsoleRouteElements } from "../console-app/ConsoleRoutes";
import { app } from "@zhin.js/client";
import { resolveConsoleEntry } from "@console/bootstrap/default-entry.mjs";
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

function DashboardHome() {
  const i18n = useI18n()
  return (
    <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
      <h1 className="text-2xl font-semibold mb-2 text-foreground">Zhin Console</h1>
      <p className="text-sm">{i18n.t("从侧栏选择一个页面，或安装注册控制台路由的插件。")}</p>
    </div>
  );
}

export function ConsoleWebHost() {
  const [ready, setReady] = React.useState(false);
  const registeredRoutes = useConsoleRouteElements();
  const routes = app._getRoutes();
  const defaultHomePath = `${shellBase}${resolveConsoleEntry(routes)}`;
  const hasRegisteredRoot = routes.some((r) => r.path === "/" || r.path === "");

  React.useEffect(() => {
    loadConsoleEntries()
      .then(() => {
        React.startTransition(() => setReady(true));
      })
      .catch((e) => {
        console.error("[console] Entry load error:", e);
        setReady(true);
      });
  }, []);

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
        {!hasRegisteredRoot ? <Route index element={<Navigate to={defaultHomePath} replace />} /> : null}
        {registeredRoutes}
        <Route path="*" element={<DashboardHome />} />
      </Route>
      <Route path="*" element={<Navigate to={defaultHomePath} replace />} />
    </Routes>
  );
}
