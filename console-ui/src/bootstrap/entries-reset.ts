/**
 * Lets `resetConsoleRuntime` clear the plugin-entry cache without importing `loadConsoleEntries`
 * (#64 `first-screen-console-ui-namespace`): that module, and the signed-in shell behind it, load only
 * after sign-in. A module that never loaded has nothing to reset.
 */
let resetEntries: (() => void) | null = null
let epoch = 0

/** Changes on every sign-out or Host switch, also before `loadConsoleEntries` has loaded. */
export function consoleEntriesEpoch(): number {
  return epoch
}

export function setConsoleEntriesReset(reset: () => void): void {
  resetEntries = reset
}

export function resetLoadedConsoleEntries(): void {
  epoch += 1
  resetEntries?.()
}
