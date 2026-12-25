import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

// `/entries` is asked for while the start-up code still loads; `loadPluginPages` picks the answer up.
const source = readFileSync(new URL('../console-ui/src/bootstrap/entries-request.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText

function setup(reply) {
  const state = { context: { apiBase: 'http://host-a', token: 'a' }, requests: [], loaded: [], shared: 0, epoch: 0 }
  const deps = {
    '../utils/auth': { captureApiRequestContext: () => ({ ...state.context }) },
    './entries-reset': { consoleEntriesEpoch: () => state.epoch },
    './console-ui-shared-module': { ensureConsoleUiShared: async () => { state.shared += 1 } },
    './loadConsoleEntries': { loadConsoleEntries: async (_options, _locale, answered) => { state.loaded.push(answered) } },
  }
  const mod = { exports: {} }
  const fetch = async (url, init) => { state.requests.push([url, init.headers]); return reply() }
  new Function('require', 'module', 'exports', 'fetch', 'console', code)(name => deps[name], mod, mod.exports, fetch, { warn() {} })
  return { state, ...mod.exports }
}
const answer = entries => () => Response.json({ entries })

test('the answer asked for ahead is handed to the loader, once', async () => {
  const { state, startEntriesRequest, loadPluginPages } = setup(answer([{ id: 'x' }]))
  startEntriesRequest()
  await loadPluginPages()
  await loadPluginPages()
  assert.deepEqual(state.requests, [['http://host-a/entries', { Authorization: 'Bearer a' }]])
  assert.deepEqual(state.loaded, [{ entries: [{ id: 'x' }] }, null], 'later loads ask the Host again')
  assert.equal(state.shared, 1)
})

test('a Host without plugin pages does not download their loader', async () => {
  const { state, startEntriesRequest, loadPluginPages } = setup(answer([]))
  startEntriesRequest()
  await loadPluginPages()
  assert.deepEqual([state.loaded, state.shared], [[], 0])
})

test('a first page that shows without the plugins does not compete with their loader', async () => {
  const { state, startEntriesRequest, peekStartedEntries, loadPluginPages } = setup(answer([{ id: 'x' }]))
  startEntriesRequest(() => true)
  assert.equal(peekStartedEntries(), null)
  await new Promise(resolve => setTimeout(resolve, 5))
  assert.deepEqual([state.loaded, state.shared], [[], 0])
  assert.deepEqual(peekStartedEntries(), { entries: [{ id: 'x' }] })
  state.context.token = 'b'
  assert.equal(peekStartedEntries(), null, 'not for another credential')
  state.context.token = 'a'
  await loadPluginPages()
  assert.deepEqual(state.loaded, [{ entries: [{ id: 'x' }] }], 'peeking leaves the answer for the loader')
})

test('a failed answer, or one for another Host or credential, is not used', async () => {
  for (const reply of [() => new Response('', { status: 503 }), () => { throw new TypeError('offline') }]) {
    const { state, startEntriesRequest, loadPluginPages } = setup(reply)
    startEntriesRequest()
    await loadPluginPages()
    assert.deepEqual(state.loaded, [null], 'the loader asks again and reports')
  }
  for (const change of [{ token: 'b' }, { apiBase: 'http://host-b' }]) {
    const { state, startEntriesRequest, loadPluginPages } = setup(answer([{ id: 'x' }]))
    startEntriesRequest()
    Object.assign(state.context, change)
    await loadPluginPages()
    assert.deepEqual(state.loaded, [null])
  }
})

test('an answer that arrives after a sign-out is not loaded: the next session asks its own Host', async () => {
  for (const reply of [answer([{ id: 'x' }]), () => new Response('', { status: 503 })]) {
    let release
    const { state, startEntriesRequest, loadPluginPages } = setup(() => new Promise(resolve => { release = () => resolve(reply()) }))
    startEntriesRequest()
    const loading = loadPluginPages()
    state.epoch += 1 // resetLoadedConsoleEntries
    release()
    await loading
    assert.deepEqual(state.loaded, [])
    await loadPluginPages()
    assert.deepEqual(state.loaded, [null])
  }
})

test('every sign-out changes the epoch, also before the loader has loaded', async () => {
  const text = readFileSync(new URL('../console-ui/src/bootstrap/entries-reset.ts', import.meta.url), 'utf8')
  const mod = { exports: {} }
  new Function('exports', ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(mod.exports)
  const before = mod.exports.consoleEntriesEpoch()
  mod.exports.resetLoadedConsoleEntries()
  assert.notEqual(mod.exports.consoleEntriesEpoch(), before)
})

test('the lazily loaded wizard and log viewer fail inside their own boundary', () => {
  const read = path => readFileSync(new URL(`../console-ui/src/components/${path}`, import.meta.url), 'utf8')
  assert.match(read('console-session-gate.tsx'), /<PageErrorBoundary>\s*<SetupWizard/u)
  assert.match(read('log-panel/LogPanel.tsx'), /<PageErrorBoundary>\s*<LogViewer/u)
})
