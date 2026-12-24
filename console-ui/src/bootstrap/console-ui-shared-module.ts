import { CONSOLE_SHARED_MODULES_KEY } from '@zhin.js/console/entries'

/**
 * Shares `@zhin.js/ui` with plugin pages (ADR 0063 D3) on first need, not at start-up
 * (#64 `first-screen-console-ui-namespace`). Plugin entries import the package through the host proxy,
 * which reads the shared-module table while the entry evaluates, so `loadConsoleEntries` awaits this
 * before importing any entry. Keeping the namespace import out of the entry module keeps the whole
 * component library (Workbench Kit included) off the sign-in page's first screen. The router's namespace
 * comes along for the same reason: whole, it brings the router's server half, which the Console never runs.
 */
let sharing: Promise<void> | null = null

export function ensureConsoleUiShared(target: Record<string, unknown> = globalThis as Record<string, unknown>): Promise<void> {
  if (sharing) return sharing
  const pending: Promise<void> = Promise.all([import('@zhin.js/ui'), import('react-router-dom')]).then(([ConsoleUi, ReactRouterDOM]) => {
    const existing = target[CONSOLE_SHARED_MODULES_KEY]
    const sharedModules = existing instanceof Map ? existing as Map<string, unknown> : new Map<string, unknown>()
    sharedModules.set('react-router', ReactRouterDOM)
    sharedModules.set('react-router-dom', ReactRouterDOM)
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
