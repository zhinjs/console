/**
 * Lets `resetConsoleRuntime` clear the plugin-entry cache without importing `loadConsoleEntries`
 * (#64 `first-screen-console-ui-namespace`): that module, and the signed-in shell behind it, load only
 * after sign-in. A module that never loaded has nothing to reset.
 */
let resetEntries: (() => void) | null = null

export function setConsoleEntriesReset(reset: () => void): void {
  resetEntries = reset
}

export function resetLoadedConsoleEntries(): void {
  resetEntries?.()
}
