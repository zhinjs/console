export function resolveConsoleEntry(routes: readonly { path?: string }[]): '/chat' | '/sandbox' | '/dashboard';
export function consoleEntryFromAnswer(
  routes: readonly { path?: string; meta?: { hideInMenu?: boolean } }[],
  answer: { entries?: unknown },
): '/dashboard' | null;
