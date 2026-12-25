// Render test of the plugin detail page for zhinjs/zhin#1250 (release cooldown): the real page
// component runs on a small keyed hook runtime with every import mocked or taken from the real
// model modules; only the version section is checked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { localeModule } from './locale-fixture.mjs'

const require = createRequire(import.meta.url)
const pages = new URL('../console-ui/src/pages/', import.meta.url)
const source = await readFile(new URL('plugin-detail.tsx', pages), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText

// Every relative `.mjs` import is the real model module.
const realModules = {}
for (const [, specifier] of source.matchAll(/from '(\.{1,2}\/[^']+\.mjs)'/g)) realModules[specifier] = await import(new URL(specifier, pages))

/** Every element of a tree, through children and element-valued props (`actions`, `overview`, …). */
function elements(value) {
  if (Array.isArray(value)) return value.flatMap(elements)
  if (!value || typeof value !== 'object' || !('props' in value)) return []
  return [value, ...Object.values(value.props ?? {}).flatMap(elements)]
}
const label = value => typeof value === 'string' || typeof value === 'number' ? String(value) : Array.isArray(value)
  ? value.map(label).join('') : value && typeof value === 'object' ? label(value.props?.children ?? '') : ''

function runtime() {
  const slots = []; let cursor = 0, dirty = false, effects = [], render, value
  const same = (a, b) => a && b && a.length === b.length && a.every((item, index) => Object.is(item, b[index]))
  const hooks = {
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
      return [slots[index], next => { const result = typeof next === 'function' ? next(slots[index]) : next; if (!Object.is(result, slots[index])) { slots[index] = result; dirty = true } }] },
    useRef(initial) { const index = cursor++; return slots[index] ?? (slots[index] = { current: initial }) },
    useMemo(fn, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) slots[index] = { value: fn(), deps }; return slots[index].value },
    useCallback(fn, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) slots[index] = { fn, deps }; return slots[index].fn },
    useEffect(fn, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) { const old = slots[index]; slots[index] = { deps, cleanup: old?.cleanup }; effects.push(() => { old?.cleanup?.(); slots[index].cleanup = fn() }) } },
  }
  return { hooks, mount(fn) { render = fn; return this.render() }, render() { let count = 0; do {
    assert.ok(++count < 40); cursor = 0; dirty = false; value = render()
    const pending = effects; effects = []; pending.forEach(fn => fn())
  } while (dirty); return value }, async settle() { for (let i = 0; i < 20; i++) { await Promise.resolve(); if (dirty || effects.length) this.render() }; return value },
  unmount() { slots.forEach(slot => slot?.cleanup?.()); effects = [] }, get value() { return value } }
}

const json = (body, ok = true, status = 200) => ({ ok, status, json: async () => body })

async function renderPage(updateItem) {
  const hooks = runtime(), prepared = [], timers = []
  const mocks = {
    react: { ...require('react'), ...hooks.hooks }, 'react/jsx-runtime': require('react/jsx-runtime'),
    'react-router-dom': { useParams: () => ({ name: 'alpha' }), useSearchParams: () => [new URLSearchParams()], Link: 'a' },
    'lucide-react': new Proxy({}, { get: () => 'icon' }),
    '../i18n': localeModule,
    '@zhin.js/ui': { Alert: 'alert', AlertDescription: 'alert-description', Badge: 'badge', Button: 'button', Card: 'card', CardContent: 'card-content',
      createPageChromeStore: () => ({}), Disclosure: 'disclosure', InlineCode: 'code', PageChromeActions: 'chrome-actions', PageChromeProvider: 'chrome-provider', PageHeader: 'page-header',
      PageShell: 'main', Skeleton: 'skeleton', useConfirm: () => ({ confirm: async () => false, ConfirmDialog: 'confirm' }), usePageChromeState: () => null },
    '../hooks/useDeveloperMode': { useDeveloperMode: () => [false, () => {}] },
    '../components/log-panel/LogPanel': { useLogPanel: () => ({}) },
    '../components/StatusState': { StatusState: 'status-state' },
    '../utils/auth': { apiFetch: async path => {
      if (path === '/api/marketplace/updates') return json({ success: true, data: [updateItem] })
      return json({ success: false, error: 'not in test' }, false, 404)
    } },
    '../utils/useInboxCacheScope': { useInboxCacheScope: () => 'scope-a' },
    '../utils/console-rpc': { requestConsole: async () => { throw new Error('not in test') } },
    '../utils/console-access.mjs': { hasConsolePermission: () => true },
    '../contracts/zhin-console': { FEATURE_RPC: { MATRIX: 'feature:matrix', LIST: 'feature:list' } },
    './introspection/JsonViewer': { JsonViewer: 'json-viewer' }, './PluginManagementSummary': { PluginManagementSummary: 'management-summary' },
    './WelcomeFlowContext': { WelcomeFlowContext: 'welcome' }, '../scope/ObjectPageLayout': { ObjectSection: 'object-section' },
    './ops/plugin-declare': { DeclarePluginDialog: 'declare' }, './plugin-page-tabs': { PluginPageTabs: 'plugin-page-tabs' }, './plugins.css': {},
    './ops/use-gateway': { gatewayRequest: async type => {
      if (type === realModules['./ops/gateway-model.mjs'].GATEWAY_RPC.PACKAGES_LIST) {
        return { packageManager: 'pnpm', packages: [{ name: 'alpha', range: '^1.0.0', dependencyType: 'dependencies', installedVersion: '1.0.0' }] }
      }
      throw new Error('not in test')
    } },
    './access/use-iam': { iamRead: async () => { throw new Error('not in test') } },
    './PackageAction': { PackageActionPanel: 'package-action-panel', usePackageAction: () => ({ busy: false, operation: null, receipt: { state: { phase: 'idle' } },
      prepare: async (operation, subject) => { prepared.push({ operation, subject }) } }) },
    ...realModules,
  }
  const module = { exports: {} }
  new Function('require', 'exports', 'module', code)(name => { assert.ok(name in mocks, name); return mocks[name] }, module.exports, module)
  const previous = { set: globalThis.setTimeout, clear: globalThis.clearTimeout }
  globalThis.setTimeout = (fn, delay) => { timers.push({ fn, delay, cleared: false }); return timers.length - 1 }
  globalThis.clearTimeout = id => { if (timers[id]) timers[id].cleared = true }
  // The timer stubs stay installed until `close()`, which unmounts and restores them.
  hooks.mount(() => module.exports.default({}))
  await hooks.settle()
  const close = () => { try { hooks.unmount() } finally { globalThis.setTimeout = previous.set; globalThis.clearTimeout = previous.clear } }
  return { hooks, prepared, timers, close, tree: () => hooks.value }
}

const updateButton = tree => elements(tree).find(item => item.type === 'button' && label(item) === '更新')
const releaseCooldown = { publishedAt: '2999-01-01T00:00:00.000Z', availableAt: '2999-01-02T00:00:00.000Z', minimumReleaseAge: 1440 }

test('an update still in the release cooldown is marked 冷却中, explained, and cannot be started (zhinjs/zhin#1250)', async () => {
  const page = await renderPage({ name: 'alpha', current: '1.0.0', latest: '1.1.0', releaseCooldown })
  const tree = page.tree()
  assert.equal(updateButton(tree).props.disabled, true)
  const badges = elements(tree).filter(item => item.type === 'badge' && label(item) === '冷却中')
  assert.equal(badges.length, 2, 'the identity badge and the note under the version facts')
  assert.ok(badges.every(badge => badge.props.variant === 'warning'))
  const note = elements(tree).find(item => item.props?.role === 'note' && label(item).includes('冷却中'))
  assert.match(label(note), /1\.1\.0 仍在发布冷却期（pnpm minimumReleaseAge 1 天），预计 .+ 之后才能安装；在此之前更新装不上这个版本。/)
  assert.ok(elements(tree).some(item => item.type === 'dt' && label(item) === '可安装时间'))
  // A re-render is scheduled for availableAt; that far ahead the delay is capped at the setTimeout limit.
  assert.ok(page.timers.some(timer => timer.delay === 2 ** 31 - 1 && !timer.cleared))
  page.close()
  assert.ok(page.timers.filter(timer => timer.delay === 2 ** 31 - 1).every(timer => timer.cleared), 'the timer is cleared on unmount')
})

test('without a cooldown the same update can be started and nothing mentions a cooldown', async () => {
  const page = await renderPage({ name: 'alpha', current: '1.0.0', latest: '1.1.0' })
  const tree = page.tree()
  const button = updateButton(tree)
  assert.equal(button.props.disabled, false)
  assert.equal(elements(tree).some(item => label(item).includes('冷却')), false)
  button.props.onClick()
  assert.deepEqual(page.prepared, [{ operation: 'update', subject: { name: 'alpha', version: '1.1.0', from: '1.0.0' } }])
  assert.equal(page.timers.some(timer => timer.delay === 2 ** 31 - 1), false)
  page.close()
})

test('a cooldown that ends while the page is open goes away when the timer fires', async () => {
  const soon = { ...releaseCooldown, availableAt: new Date(Date.now() + 60_000).toISOString() }
  const page = await renderPage({ name: 'alpha', current: '1.0.0', latest: '1.1.0', releaseCooldown: soon })
  assert.equal(updateButton(page.tree()).props.disabled, true)
  const timer = page.timers.find(item => !item.cleared && item.delay > 0 && item.delay <= 60_000)
  assert.ok(timer)
  const realNow = Date.now
  Date.now = () => Date.parse(soon.availableAt) + 1
  try { timer.fn(); page.hooks.render() } finally { Date.now = realNow }
  assert.equal(updateButton(page.tree()).props.disabled, false)
  page.close()
})
