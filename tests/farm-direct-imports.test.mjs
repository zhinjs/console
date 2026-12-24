import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { createDirectImports, DIRECT_IMPORT_PACKAGES, resolveModule } from '../scripts/farm-direct-imports.mjs'

// The index of a component library puts all of it on the first screen; imports go to the defining modules.
const root = realpathSync(mkdtempSync(join(tmpdir(), 'direct-imports-')))
const file = (path, text) => { const at = join(root, path); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, text); return at }
file('node_modules/kit/package.json', JSON.stringify({ exports: { '.': { types: './index.d.ts', import: './index.js' } } }))
file('node_modules/kit/index.js', `import { inner as renamed } from './inner.js'
import * as Dialog from './dialog.js'
export * from './button.js'
export { default as Icon } from './icon.js'
export { renamed, Dialog }
export const own = 1
`)
const at = name => JSON.stringify(join(root, 'node_modules/kit', name))
file('node_modules/kit/inner.js', 'export const inner = 1')
file('node_modules/kit/button.js', 'export function Button() {}\nexport const [a] = [1]')
file('node_modules/kit/icon.js', 'export default 1')
file('node_modules/kit/dialog.js', 'export const Root = 1')
const page = join(root, 'src/page.tsx')
const { rewrite } = createDirectImports(['kit'])

test('named imports go to the defining modules, through re-exports, renames, defaults and namespaces', () => {
  assert.equal(rewrite(`import { Button, Icon as I, renamed, Dialog } from 'kit'`, page),
    `import { Button } from ${at('button.js')}; import { default as I } from ${at('icon.js')}; import { inner as renamed } from ${at('inner.js')}; import * as Dialog from ${at('dialog.js')};`)
  assert.equal(rewrite(`export { Button as B } from 'kit'`, page), `export { Button as B } from ${at('button.js')};`)
})

test('types, unknown names and what the index itself defines stay imports of the package', () => {
  assert.equal(rewrite(`import { Button, type Props, Missing, own } from 'kit'`, page), `import { type Props, Missing, own } from "kit"; import { Button } from ${at('button.js')};`)
  for (const code of [`import type { Button } from 'kit'`, `import { own } from 'kit'`, `import 'kit'`, `const kit = import('kit')`, `import { Button } from './kit'`]) assert.equal(rewrite(code, page), null, code)
})

test('a namespace import is split by member only when nothing uses it whole', () => {
  assert.equal(rewrite(`import * as Kit from 'kit'\nconst D = Kit.Dialog.Root, b = <Kit.Button />`, page),
    `import * as Kit_Dialog from ${at('dialog.js')}; import { Button as Kit_Button } from ${at('button.js')};\nconst D = Kit_Dialog.Root, b = <Kit_Button />`)
  assert.equal(rewrite(`import * as Kit from 'kit'\nshare(Kit, Kit.Button)`, page), null)
  assert.equal(rewrite(`import * as Kit from 'kit'\nKit.own`, page), null)
})

test('the lines below an import keep their numbers', () => {
  const code = `import {\n  Button,\n  Icon,\n} from 'kit'\nconst here = 5\n`
  assert.equal(rewrite(code, page).split('\n').indexOf('const here = 5'), 4)
})

test('every package resolves, and to the module files its index re-exports', () => {
  const main = new URL('../client/main.tsx', import.meta.url).pathname
  for (const name of DIRECT_IMPORT_PACKAGES) assert.ok(resolveModule(name, main), name)
  const { locate } = createDirectImports()
  for (const [name, item, end] of [['@zhin.js/ui', 'Button', '/button.js'], ['lucide-react', 'Menu', '/icons/menu.mjs'], ['@zhin.js/client', 'createConsoleApp', '/dist/app.js'], ['radix-ui', 'Dialog', '/react-dialog/dist/index.mjs']]) {
    const found = locate(resolveModule(name, main), item)
    assert.ok(found?.file.endsWith(end), `${name} ${item}: ${found?.file}`)
    assert.ok(readFileSync(found.file, 'utf8').length > 0)
  }
})
