import assert from 'node:assert/strict'
import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import dynamicImport from '../scripts/farm-runtime-dynamic-import.mjs'

// The module system Farm puts in the page, as installed: an upgrade that changes it fails here.
const farmCore = realpathSync(new URL('../node_modules/@farmfe/core/package.json', import.meta.url))
const runtime = dirname(createRequire(farmCore).resolve('@farmfe/runtime/package.json'))
const { ModuleSystem } = await import(pathToFileURL(join(runtime, 'dist/module-system.js')))

/** `dialog.js` has a module that reads `scroll` out of `scroll.js` when it runs, like Radix and react-remove-scroll. */
function page({ plugins = [dynamicImport], styles = false } = {}) {
  const system = new ModuleSystem()
  const chunks = {
    'dialog.js': () => system.register('dialog', (module, exports, require) => { exports.scroll = require('scroll').value }),
    'scroll.js': () => system.register('scroll', (module, exports) => { exports.value = 'ready' }),
    'dialog.css': () => {},
  }
  const downloads = {}, requested = []
  system.resourceLoader.load = ({ path }) => {
    if (system.resourceLoader.isResourceLoaded(path)) return Promise.resolve()
    if (downloads[path]) return downloads[path].done
    requested.push(path)
    let arrive, fail
    const done = new Promise((resolve, reject) => {
      arrive = () => { chunks[path](); system.resourceLoader.setLoadedResource(path); resolve() }
      fail = () => { downloads[path] = null; reject(new Error(`${path} failed`)) }
    })
    downloads[path] = { done, arrive, fail }
    return done
  }
  system.setPlugins(plugins)
  system.setDynamicModuleResourcesMap([{ path: 'dialog.js', type: 0 }, { path: 'scroll.js', type: 0 }, { path: 'dialog.css', type: 1 }], { dialog: styles ? [0, 1, 2] : [0, 1] })
  system.bootstrap()
  return { system, downloads, requested }
}

test('a second import() waits for the chunks the first one is still downloading', async () => {
  const { system, downloads, requested } = page()
  const first = system.farmDynamicRequire('dialog')
  downloads['dialog.js'].arrive()
  const second = system.farmDynamicRequire('dialog')
  downloads['scroll.js'].arrive()
  assert.equal((await second).scroll, 'ready')
  assert.equal(await first, await second)
  assert.deepEqual(requested, ['dialog.js', 'scroll.js'])
})

test('Farm alone still runs the module too early (drop the plugin once it does not)', async (t) => {
  // Outside a browser the runtime asks `nodeRequire` for a missing module; in the page it answers `{}` itself.
  globalThis.nodeRequire = () => ({})
  t.after(() => { delete globalThis.nodeRequire })
  const { system, downloads } = page({ plugins: [] })
  void system.farmDynamicRequire('dialog')
  downloads['dialog.js'].arrive()
  assert.equal((await system.farmDynamicRequire('dialog')).scroll, undefined)
  downloads['scroll.js'].arrive()
})

test('a chunk that failed is asked for again by the next import()', async (t) => {
  t.mock.method(console, 'error', () => {})
  const { system, downloads, requested } = page()
  const first = system.farmDynamicRequire('dialog')
  downloads['dialog.js'].arrive()
  downloads['scroll.js'].fail()
  await assert.rejects(first)
  const second = system.farmDynamicRequire('dialog')
  downloads['scroll.js'].arrive()
  assert.equal((await second).scroll, 'ready')
  assert.deepEqual(requested, ['dialog.js', 'scroll.js', 'scroll.js'])
})

test('a style sheet that failed does not keep the next import() from running the module', async (t) => {
  t.mock.method(console, 'error', () => {})
  const { system, downloads } = page({ styles: true })
  const first = system.farmDynamicRequire('dialog')
  downloads['dialog.js'].arrive()
  downloads['scroll.js'].arrive()
  downloads['dialog.css'].fail()
  await assert.rejects(first)
  assert.equal((await system.farmDynamicRequire('dialog')).scroll, 'ready')
})

test('a module Farm lists no chunks for runs as before', async () => {
  const { system } = page()
  system.register('plain', (module, exports) => { exports.value = 1 })
  assert.equal((await system.farmDynamicRequire('plain')).value, 1)
})

test('the site is built with the plugin', () => {
  assert.match(readFileSync(new URL('../farm.config.ts', import.meta.url), 'utf8'), /runtime: \{ plugins: \[[^\]]*farm-runtime-dynamic-import\.mjs/u)
})
