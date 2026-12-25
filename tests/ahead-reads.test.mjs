import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'
import * as access from '../console-ui/src/utils/console-access.mjs'
import { loadAhead } from './helpers/ahead.mjs'

// What 首页 reads is asked for while its code downloads (client/early.ts); the page picks the answers up.
function setup(reply = path => Response.json({ success: true, data: path })) {
  const state = { context: { apiBase: 'http://host-a', token: 'a' }, requests: [] }
  const ahead = loadAhead({
    captureApiRequestContext: () => ({ ...state.context }),
    apiFetch: async (path, init) => { state.requests.push([path, init.method ?? 'GET', init.body]); return reply(path) },
  })
  return { state, ...ahead }
}
const signal = new AbortController().signal

test('a GET asked for ahead is not sent again, once', async () => {
  const { state, fetchAhead, apiFetchAhead } = setup()
  fetchAhead(['/api/stats'])
  assert.equal((await (await apiFetchAhead('/api/stats', { signal })).json()).data, '/api/stats')
  assert.equal(state.requests.length, 1)
  await apiFetchAhead('/api/stats', { signal })
  await apiFetchAhead('/api/logs', { signal })
  assert.deepEqual(state.requests.map(([path]) => path), ['/api/stats', '/api/stats', '/api/logs'])
})

test('answers for another Host or credential, and old ones, are not used', async (t) => {
  for (const change of [{ apiBase: 'http://host-b' }, { token: 'b' }, null]) {
    const { state, fetchAhead, apiFetchAhead, requestConsoleAhead, consoleAhead, createAheadRead } = setup()
    const read = createAheadRead()
    fetchAhead(['/api/stats'])
    requestConsoleAhead(['endpoint.list'])
    await read.start('k', async () => ({ n: 1 }))
    const now = Date.now()
    if (change) Object.assign(state.context, change)
    else t.mock.method(Date, 'now', () => now + 11_000)
    await apiFetchAhead('/api/stats', { signal })
    assert.equal(state.requests.filter(([path]) => path === '/api/stats').length, 2)
    assert.equal(await consoleAhead('endpoint.list', async () => 'asked'), 'asked')
    assert.equal(read.take('k'), null)
    t.mock.restoreAll()
  }
})

test('an RPC asked for ahead gives its data, once', async () => {
  const { state, requestConsoleAhead, consoleAhead } = setup()
  requestConsoleAhead(['endpoint.list'])
  assert.equal(await consoleAhead('endpoint.list', async () => 'asked'), '/api/console/request')
  assert.equal(await consoleAhead('endpoint.list', async () => 'asked'), 'asked')
  assert.equal(state.requests[0][1], 'POST')
  assert.equal(JSON.parse(state.requests[0][2]).type, 'endpoint.list')
})

test('a read started ahead is there at once when finished, awaited when not, and only for the same key', async () => {
  const { createAheadRead } = setup()
  const read = createAheadRead()
  let finish
  const pending = read.start('zh', () => new Promise(resolve => { finish = resolve }))
  const early = read.take('zh')
  assert.equal(early.value, null)
  finish({ n: 1 })
  await pending
  assert.deepEqual(await early.result, { n: 1 })
  await read.start('zh', async () => ({ n: 2 }))
  assert.deepEqual(read.take('zh').value, { n: 2 })
  await read.start('zh', async () => ({ n: 3 }))
  assert.equal(read.take('en'), null)
  await assert.rejects(read.start('zh', async () => { throw new Error('down') }), /down/)
  assert.equal(read.take('zh'), null, 'a failure known already is asked anew')
})

test('what failed ahead is asked again, except after a sign-out', async () => {
  let up = false
  const { state, fetchAhead, apiFetchAhead, requestConsoleAhead, consoleAhead } = setup(path => up ? Response.json({ data: path }) : new Response('', { status: 502 }))
  fetchAhead(['/api/stats', '/api/logs'])
  requestConsoleAhead(['login.list', 'endpoint.list'])
  await new Promise(resolve => setTimeout(resolve))
  up = true
  assert.equal((await apiFetchAhead('/api/stats', { signal })).status, 200)
  assert.equal(await consoleAhead('login.list', async () => 'asked'), 'asked')
  const sent = state.requests.length
  const late = [apiFetchAhead('/api/logs', { signal }), consoleAhead('endpoint.list', async () => 'asked')]
  state.context.token = null
  for (const answer of await Promise.allSettled(late)) assert.equal(answer.status, 'rejected')
  assert.equal(state.requests.length, sent)
})

test('a refusal is an answer, not asked again', async () => {
  const { state, fetchAhead, apiFetchAhead } = setup(() => new Response('{}', { status: 403 }))
  fetchAhead(['/api/stats'])
  assert.equal((await apiFetchAhead('/api/stats', { signal })).status, 403)
  assert.equal(state.requests.length, 1)
})

test('an answer that came in time is still readable after the time limit', async (t) => {
  const limit = new AbortController()
  t.mock.method(AbortSignal, 'timeout', () => limit.signal)
  const ahead = loadAhead({ apiFetch: async (path, init) => new Response(new ReadableStream({
    start(controller) {
      init.signal.addEventListener('abort', () => { try { controller.error(init.signal.reason) } catch { /* closed */ } })
      setTimeout(() => { controller.enqueue(new TextEncoder().encode('{"data":1}')); }, 1)
      setTimeout(() => { try { controller.close() } catch { /* aborted */ } }, 2)
    },
  })) })
  ahead.fetchAhead(['/api/stats'])
  await new Promise(resolve => setTimeout(resolve, 20))
  limit.abort(new Error('timeout'))
  assert.deepEqual(await (await ahead.apiFetchAhead('/api/stats', { signal })).json(), { data: 1 })
})

test('nothing asked for ahead is used once the first page is another one', async () => {
  const { state, fetchAhead, apiFetchAhead, createAheadRead, dropAhead } = setup()
  const read = createAheadRead()
  fetchAhead(['/api/stats'])
  await read.start('k', async () => ({ n: 1 }))
  dropAhead()
  assert.equal(read.take('k'), null)
  await apiFetchAhead('/api/stats', { signal })
  assert.equal(state.requests.length, 2)
})

test('首页 asks ahead only for the RPCs the principal may read', () => {
  const source = readFileSync(new URL('../console-ui/src/bootstrap/home-reads.ts', import.meta.url), 'utf8')
  const mod = { exports: {} }
  const deps = {
    '@zhin.js/console': { LOGIN_RPC: { LIST: 'login.list' } },
    '../contracts/zhin-console': { CONSOLE_REST: {}, ENDPOINT_RPC: { LIST: 'endpoint.list' } },
    '../utils/console-access.mjs': access,
  }
  new Function('require', 'module', 'exports', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(name => deps[name], mod, mod.exports)
  const rpcs = permissions => mod.exports.homeRpcs(access.createConsoleAccess(permissions && { permissions }))
  assert.deepEqual(rpcs(null), ['plugin.root.control', 'endpoint.list', 'login.list'])
  assert.deepEqual(rpcs(['status.view']), [])
  assert.deepEqual(rpcs(['endpoint.view']), ['endpoint.list'])
  assert.deepEqual(rpcs(['endpoint.operate']), [])
})
