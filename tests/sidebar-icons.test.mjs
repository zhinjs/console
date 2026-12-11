import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as lucide from 'lucide-react'
import ts from 'typescript'

const read = path => readFileSync(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')

test('every builtin route icon has a sidebar mapping instead of falling back to a blank circle', () => {
  const shell = read('registerBuiltinShell.tsx')
  const icons = read('components/sidebarMenuIcons.ts')
  const table = icons.slice(icons.indexOf('SIDEBAR_LUCIDE_BY_NAME')).match(/\{([\s\S]*?)\}/)[1]
  const mapped = new Set(table.split(',').map(entry => entry.trim()).filter(Boolean))
  const used = [...new Set([...shell.matchAll(/icon: '([A-Za-z0-9]+)'/g)].map(match => match[1]))]
  assert.ok(used.length > 10, 'expected the builtin routes to declare icons')
  assert.deepEqual(used.filter(name => !mapped.has(name)), [])
})

test('all official plugin and adapter sidebar icons map to valid lucide-react exports', async () => {
  const iconsSource = read('components/sidebarMenuIcons.ts')
  const js = ts.transpileModule(iconsSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', js)(
    (id) => (id === 'lucide-react' ? lucide : {}),
    mod,
    mod.exports,
  )
  const { getSidebarLucideIcon } = mod.exports
  const required = [
    'Rss', 'Calendar', 'ShieldAlert', 'Gamepad2', 'QrCode', 'Link',
    'Wallet', 'MessageSquare', 'Github', 'Radio', 'Bot', 'Terminal',
    'Database', 'Clock', 'Mail', 'Globe', 'Server',
  ]
  for (const name of required) {
    assert.ok(getSidebarLucideIcon(name), `expected sidebar icon mapping for ${name}`)
  }
})
