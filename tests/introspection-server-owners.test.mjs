import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// console#64 (#82 follow-up): a Host that sends `owners` counts every matching row per plugin and filters
// with `plugin=`, so the pills are no longer 本页统计.
test('plugin pills use the Host counts and filter on the Host when it sends owners', () => {
  const page = readFileSync(new URL('../console-ui/src/pages/introspection/index.tsx', import.meta.url), 'utf8')
  assert.match(page, /if \(targetPlugin\) params\.set\('plugin', targetPlugin\)/)
  assert.match(page, /owners=\{data\?\.owners\}/)
  const explorer = readFileSync(new URL('../console-ui/src/pages/introspection/CapabilityExplorer.tsx', import.meta.url), 'utf8')
  assert.match(explorer, /const serverOwners = owners && owners\.length > 0 && onPluginChange \? owners : null/)
  assert.match(explorer, /if \(!ownerFilter \|\| serverOwners\) return indexedItems/)
})
