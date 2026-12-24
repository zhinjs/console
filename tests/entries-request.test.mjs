import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

// `/entries` is asked for while the start-up code still loads; `loadPluginPages` picks the answer up.
const source = readFileSync(new URL('../console-ui/src/bootstrap/entries-request.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText

function setup(reply) {
  const state = { context: { apiBase: 'http://host-a', token: 'a' }, requests: [], loaded: [], shared: 0 }
  const deps = {
    '../utils/auth': { captureApiRequestContext: () => ({ ...state.context }) },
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
