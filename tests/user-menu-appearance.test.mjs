import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

const source = readFileSync(new URL('../console-ui/src/components/UserMenu.tsx', import.meta.url), 'utf8')

test('the user menu holds the appearance modes and opens the appearance dialog after menu close without Popover racing', () => {
  assert.equal(existsSync(new URL('../console-ui/src/components/ThemeToggle.tsx', import.meta.url)), false)
  assert.equal(existsSync(new URL('../console-ui/src/theme/appearance.css', import.meta.url)), false)
  assert.doesNotMatch(source, /openAppearanceAfterClose|Popover/u)
  assert.match(source, /<DropdownMenuRadioGroup value=\{mode\} onValueChange=\{value => setMode\(value as ThemeMode\)\}>/u)
  assert.match(source, /window\.setTimeout\(\(\) => setAppearanceOpen\(true\), 0\)/u)
  assert.match(source, /<Dialog open=\{appearanceOpen\} onOpenChange=\{setAppearanceOpen\}>/u)
})
