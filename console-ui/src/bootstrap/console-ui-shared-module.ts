import { CONSOLE_SHARED_MODULES_KEY } from '@zhin.js/contract'

/**
 * Shares `@zhin.js/console-ui` with plugin pages (ADR 0063 D3) on first need, not at start-up
 * (#64 `first-screen-console-ui-namespace`). Plugin entries import the package through the host proxy,
 * which reads the shared-module table while the entry evaluates, so `loadConsoleEntries` awaits this
 * before importing any entry. Keeping the namespace import out of the entry module keeps the whole
 * component library (Workbench Kit included) off the sign-in page's first screen.
 */
let sharing: Promise<void> | null = null

export function ensureConsoleUiShared(target: Record<string, unknown> = globalThis as Record<string, unknown>): Promise<void> {
  if (sharing) return sharing
  const pending: Promise<void> = import('@zhin.js/console-ui').then((ConsoleUi) => {
    const existing = target[CONSOLE_SHARED_MODULES_KEY]
    const sharedModules = existing instanceof Map ? existing as Map<string, unknown> : new Map<string, unknown>()
    ConsoleUi.registerConsoleUiSharedModule(ConsoleUi, sharedModules, target)
    target[CONSOLE_SHARED_MODULES_KEY] = sharedModules
  }).catch((error: unknown) => {
    // A failed chunk load may succeed on the next sign-in; do not cache the failure.
    if (sharing === pending) sharing = null
    throw error
  })
  sharing = pending
  return pending
}
