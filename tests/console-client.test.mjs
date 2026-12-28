import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as replyCapture from '../console-ui/src/utils/rpc-reply-capture.mjs'
import * as eventStreamStatus from '../console-ui/src/utils/event-stream-status.mjs'
import * as retryAfter from '../console-ui/src/utils/retry-after.mjs'
import { localeModule, isLocaleImport } from './locale-fixture.mjs'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText

function fixture() {
  const created = [], cleared = []
  let session = { apiBase: 'https://host-a.invalid', token: 'token-a' }
  const responses = []
  const app = { name: 'registry' }
  const sdk = {
    createConsoleApp: () => app,
    createConsoleClient: options => {
      const client = { options, connected: 0, app: options.app, disposedApp: false,
        transport: { disposed: false, dispose() { this.disposed = true } },
        connect() { this.connected++ }, dispose() { this.disposedApp = true } }
      created.push(client)
      return client
    },
  }
  const auth = {
    getApiBase: () => session.apiBase,
    endRejectedSession: async ({ apiBase, token }) => {
      if (!token || session.apiBase !== apiBase || session.token !== token) return
      cleared.push('auth-required'); session = { ...session, token: null }
    },
    observeHostGatewayReply: response => observed.push(response.status),
  }
  const observed = []
  const module = { exports: {} }
  const globals = { window: {}, fetch: async () => responses.shift() }
  new Function('require', 'exports', 'module', 'window', 'fetch', compile(read('console-ui/src/utils/console-client.ts').replace('import.meta', '({ env: {} })')))(
    name => name === '@zhin.js/client' ? sdk : name === './auth' ? auth : name === './rpc-reply-capture.mjs' ? replyCapture : name === './event-stream-status.mjs' ? eventStreamStatus : assert.fail(`unexpected dependency ${name}`),
    module.exports, module, globals.window, globals.fetch,
  )
  return { ...module.exports, created, cleared, observed, responses, registry: app, switchSession(next) { session = next } }
}

test('one connected client serves the session, and code outside React reads the same transport', () => {
  const f = fixture()
  const client = f.getConsoleClient()
  assert.equal(f.getConsoleClient(), client)
  assert.equal(f.getConsoleTransport(), client.transport)
  assert.equal(f.created.length, 1)
  assert.equal(client.connected, 1)
  assert.equal(f.app, f.registry)
  assert.equal(client.options.app, f.registry, 'the client registers plugin routes in the page-wide registry')
})

test('ending a session disposes its transport but keeps the route registry for the next one', () => {
  const f = fixture()
  const first = f.getConsoleClient()
  f.resetConsoleClient()
  assert.equal(first.transport.disposed, true)
  assert.equal(first.disposedApp, false, 'client.dispose() would also clear the built-in routes')
  const second = f.getConsoleClient()
  assert.notEqual(second, first)
  assert.equal(second.options.app, f.registry)
  assert.equal(second.connected, 1)
})

test('a 401 on a transport request ends the session, but not one that was already replaced', async () => {
  const f = fixture()
  const { fetch } = f.getConsoleClient().options.transportConfig
  f.responses.push({ status: 200 })
  await fetch('https://host-a.invalid/api/events')
  assert.deepEqual(f.cleared, [])

  f.responses.push({ status: 401 })
  const stale = fetch('https://host-a.invalid/api/console/request', { headers: { Authorization: 'Bearer token-a' } })
  f.switchSession({ apiBase: 'https://host-b.invalid', token: 'token-b' })
  await stale
  assert.deepEqual(f.cleared, [], 'a late answer from the previous Host must not sign the new session out')

  f.responses.push({ status: 401 })
  await fetch('https://host-b.invalid/api/events', { headers: { Authorization: 'Bearer token-a' } })
  assert.deepEqual(f.cleared, [], 'a request sent with the previous credential must not end the new session')

  f.responses.push({ status: 401 })
  await fetch('https://host-b.invalid/api/console/request', { headers: { Authorization: 'Bearer token-b' } })
  assert.deepEqual(f.cleared, ['auth-required'])
})

/** The SDK's real transport and the real auth module, over fake browser storage and network. */
async function signedIn(t, reply) {
  const storage = () => {
    const items = new Map()
    return { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: key => items.delete(key) }
  }
  const events = [], sent = []
  const browser = {
    localStorage: storage(), sessionStorage: storage(),
    window: { location: { origin: 'https://console.invalid' }, dispatchEvent: event => { events.push(event.type); return true } },
    fetch: async (url, init) => { sent.push(init.headers.Authorization); return reply() },
  }
  for (const [name, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
    t.after(() => { if (previous) Object.defineProperty(globalThis, name, previous); else delete globalThis[name] })
  }
  const load = (path, resolve) => {
    const module = { exports: {} }
    new Function('require', 'exports', 'module', compile(read(path)).replace('import.meta', '({ env: {} })'))(resolve, module.exports, module)
    return module.exports
  }
  const auth = load('console-ui/src/utils/auth.ts', name => name === './retry-after.mjs' ? retryAfter : isLocaleImport(name) ? localeModule : assert.fail(name))
  // The package entry pulls in React components; the transport module alone is what sends requests.
  const { ConsoleTransport } = await import('../node_modules/@zhin.js/client/dist/transport/console-transport.js')
  const sdk = {
    createConsoleApp: () => ({}),
    createConsoleClient: options => ({ transport: new ConsoleTransport(options.transportConfig), connect() {} }),
  }
  const session = load('console-ui/src/utils/console-client.ts', name => ({
    '@zhin.js/client': sdk, './auth': auth, './rpc-reply-capture.mjs': replyCapture, './event-stream-status.mjs': eventStreamStatus,
  })[name] ?? assert.fail(name))
  auth.setApiBase('https://host-a.invalid')
  auth.setToken('expired')
  t.after(() => session.resetConsoleClient())
  return { auth, events, sent, transport: session.getConsoleTransport() }
}

test('with the real SDK transport, the first 401 after the session expired asks to sign in, exactly once', async t => {
  const { auth, events, sent, transport } = await signedIn(t, () => Response.json({ success: false, error: 'Unauthorized' }, { status: 401 }))
  // A page sends several reads at once; every one of them is rejected.
  const results = await Promise.allSettled([transport.sendRequest({ type: 'a' }), transport.sendRequest({ type: 'b' })])
  assert.deepEqual(results.map(result => result.status), ['rejected', 'rejected'])
  assert.deepEqual(sent, ['Bearer expired', 'Bearer expired'])
  assert.deepEqual(events, ['zhin:auth-required'])
  assert.equal(auth.getToken(), null)
})

test('with the real SDK transport, a 401 whose body is not JSON also asks to sign in', async t => {
  const { auth, events, transport } = await signedIn(t, () => new Response('<h1>401</h1>', { status: 401 }))
  await assert.rejects(transport.sendRequest({ type: 'a' }))
  assert.deepEqual(events, ['zhin:auth-required'])
  assert.equal(auth.getToken(), null)
})

test('an event stream opened with the previous credential does not end a session renewed during its history read', async t => {
  let auth
  const replies = [
    () => { auth.setToken('renewed'); return Response.json({ success: true, data: { items: [], runtimeId: 'r', latestEventId: 0, hasMore: false } }) },
    () => Response.json({ success: false, error: 'Unauthorized' }, { status: 401 }),
  ]
  const session = await signedIn(t, () => replies.shift()())
  auth = session.auth
  t.mock.method(console, 'error', () => {})
  session.transport.connect()
  while (replies.length) await new Promise(resolve => setImmediate(resolve))
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(session.sent, ['Bearer expired', 'Bearer expired'])
  assert.deepEqual(session.events, [])
  assert.equal(auth.getToken(), 'renewed')
})

test('every transport reply reaches the instance banner observer (instance_* replies of SDK reads)', async () => {
  const f = fixture()
  const { fetch } = f.getConsoleClient().options.transportConfig
  f.responses.push({ status: 503 }, { status: 200 })
  await fetch('https://host-a.invalid/api/console/request')
  await fetch('https://host-a.invalid/api/console/request')
  assert.deepEqual(f.observed, [503, 200], 'the observer filters by status itself')
})

test('the shell hands the session client to the SDK hooks and shows live connection state without a missed update', () => {
  const main = read('client/main.tsx')
  assert.match(main, /<ConsoleClientProvider client=\{client\}>/)
  assert.match(main, /React\.useState\(getConsoleClient\)/)
  const hook = read('console-ui/src/hooks/use-console-connected.ts')
  assert.match(hook, /useSyncExternalStore\(/)
  assert.match(hook, /transport\.onConnectionChange\(notify\)/)
  for (const path of ['console-ui/src/layouts/dashboard.tsx', 'console-ui/src/pages/endpoint-detail/useEndpointConsole.tsx']) {
    const source = read(path)
    assert.match(source, /const connected = useConsoleConnected\(\)/, path)
    assert.doesNotMatch(source, /useConsoleTransport/, path)
  }
  assert.doesNotMatch(read('console-ui/src/pages/dashboard.tsx'), /useConsoleTransport/)
  assert.match(read('console-ui/src/utils/console-runtime.ts'), /resetConsoleClient\(\)/)
})
