import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// #64 `first-screen-console-ui-namespace`: the sign-in page carried the whole signed-in shell and the
// whole @zhin.js/console-ui namespace (shared with plugin pages), 557.8 KB of first-screen JS (gzip).
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const main = read('client/main.tsx')
const entries = read('console-ui/src/bootstrap/loadConsoleEntries.ts')

test('the entry neither imports the console-ui namespace nor the signed-in shell statically', () => {
  assert.doesNotMatch(main, /import \* as \w+ from ["']@zhin\.js\/console-ui["']/u)
  assert.doesNotMatch(main, /^import \{[^}]*ConsoleWebHost[^}]*\} from/mu)
  assert.match(main, /lazyPage\(async \(\) => \{\s*const \{ ConsoleWebHost: Shell \} = await import\(["']\.\/host\/ConsoleWebHost["']\)/u)
  assert.match(main, /<PageErrorBoundary>\s*<ConsoleWebHost \/>\s*<\/PageErrorBoundary>/u, 'a failed shell chunk shows a retry, not a blank page')
})

test('console-ui is shared before the first plugin entry loads', () => {
  const shared = entries.indexOf('await ensureConsoleUiShared()')
  const register = entries.indexOf('await registerConsolePluginsFromEntries(')
  assert.ok(shared > 0 && shared < register, 'ensureConsoleUiShared runs before the entries are imported')
  const helper = read('console-ui/src/bootstrap/console-ui-shared-module.ts')
  assert.match(helper, /import\('@zhin\.js\/console-ui'\)/u)
  assert.match(helper, /registerConsoleUiSharedModule\(ConsoleUi, sharedModules, target\)/u)
})

test('sign-out resets plugin entries without importing their loader', () => {
  const runtime = read('console-ui/src/utils/console-runtime.ts')
  assert.doesNotMatch(runtime, /bootstrap\/loadConsoleEntries/u)
  assert.match(runtime, /resetLoadedConsoleEntries\(\)/u)
  assert.match(entries, /^setConsoleEntriesReset\(resetConsoleEntries\)$/mu)
})
