import { fetchAhead, requestConsoleAhead } from "@console/bootstrap/ahead";
import { HOME_READS, homeRpcs } from "@console/bootstrap/home-reads";
import { consoleEntryFromAnswer } from "@console/bootstrap/default-entry.mjs";
import { startEntriesRequest } from "@console/bootstrap/entries-request";
import { createConsoleAccess } from "@console/utils/console-access.mjs";
import { startConsoleSession } from "@console/utils/console-auth-api";
import { meAccessReport, sessionView } from "@console/utils/console-auth-model.mjs";
import { runQueryPrefillMiddleware, takeLoginLink, type InitialSession } from "./middleware/queryPrefill";
import { getRouterBasename } from "./pagesBase";

/**
 * What a start can begin before React, the router and the page table are evaluated: main.tsx imports this
 * module first, so the network works while they run. Keep its imports small.
 */

// Removes `#token=` (and a rejected `?token=`) from the address bar before anything else.
export const initialSession: InitialSession = runQueryPrefillMiddleware(takeLoginLink());

const siteRelativePath = () => window.location.pathname.slice((getRouterBasename() ?? "").length);

/** Whether the address bar holds 首页 (the site's root, or its own address). */
export function startsAtHome(): boolean {
  const path = siteRelativePath();
  return path === "" || path === "/" || path === "/dashboard";
}

// Signed in already: read `/auth/me` and `/entries` and download the shell and the page in the address bar
// together, instead of one after the other. Each is picked up, or tried again and reported,
// where it is used.
if (initialSession.authed) {
  const session = startConsoleSession();
  startEntriesRequest((answer) => startsAtHome() && (siteRelativePath() === "/dashboard" || consoleEntryFromAnswer([], answer) !== null));
  void import("./host/ConsoleWebHost").catch(() => undefined);
  if (startsAtHome()) {
    void import("@console/pages/dashboard").catch(() => undefined);
    fetchAhead(Object.values(HOME_READS));
    void session.then((result) => {
      if (result.ok && sessionView(result.data) === "shell") requestConsoleAhead(homeRpcs(createConsoleAccess(meAccessReport(result.data))));
    });
  }
}
