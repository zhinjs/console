import { startEntriesRequest } from "@console/bootstrap/entries-request";
import { startConsoleSession } from "@console/utils/console-auth-api";
import { runQueryPrefillMiddleware, takeLoginLink, type InitialSession } from "./middleware/queryPrefill";
import { getRouterBasename } from "./pagesBase";

/**
 * What a start can begin before React, the router and the page table are evaluated: main.tsx imports this
 * module first, so the network works while they run. Keep its imports small.
 */

// Removes `#token=` (and a rejected `?token=`) from the address bar before anything else.
export const initialSession: InitialSession = runQueryPrefillMiddleware(takeLoginLink());

// Signed in already: read `/auth/me` and `/entries` and download the shell and the page in the address bar
// together, instead of one after the other. Each is picked up, or tried again and reported,
// where it is used.
if (initialSession.authed) {
  startConsoleSession();
  startEntriesRequest();
  void import("./host/ConsoleWebHost").catch(() => undefined);
  const path = window.location.pathname.slice((getRouterBasename() ?? "").length);
  if (path === "" || path === "/" || path === "/dashboard") void import("@console/pages/dashboard").catch(() => undefined);
}
