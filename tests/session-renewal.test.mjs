import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as authModel from '../console-ui/src/utils/console-auth-model.mjs'
import * as replyCapture from '../console-ui/src/utils/rpc-reply-capture.mjs'
import * as eventStreamStatus from '../console-ui/src/utils/event-stream-status.mjs'
import * as retryAfter from '../console-ui/src/utils/retry-after.mjs'
import { localeModule, isLocaleImport } from './locale-fixture.mjs'

/*
 * Own password change: the Host revokes every session before it answers with a new one, so other requests can be
 * answered 401 first. Real auth module, `/auth/*` calls and SDK transport, over fake storage and network.
 */

const load = (path, resolve) => {
  const source = readFileSync(new URL(`../console-ui/src/utils/${path}`, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const module = { exports: {} }
  new Function('require', 'exports', 'module', compiled.replace('import.meta', '({ env: {} })'))(resolve, module.exports, module)
  return module.exports
}
const settle = () => new Promise(resolve => setTimeout(resolve, 5))
const unauthorized = () => Response.json({ success: false, code: 'unauthorized', error: 'Unauthorized' }, { status: 401 })
const changed = () => Response.json({ success: true, data: { changed: true, token: 'new', expiresAt: 9 } })

async function signedIn(t, { persistent = true } = {}) {
  const storage = () => {
    const items = new Map()
    return { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: key => items.delete(key) }
  }
  const events = [], passwordTokens = []
  let answerPassword
  const window = Object.assign(new EventTarget(), { location: { origin: 'https://console.invalid' } })
  window.addEventListener('zhin:auth-required', event => events.push(event.type))
  const browser = {
    localStorage: storage(), sessionStorage: storage(),
    window,
    // Every request but the password change meets the revoked session.
    fetch: (url, init) => {
      if (!String(url).endsWith('/auth/password')) return Promise.resolve(unauthorized())
      passwordTokens.push(init.headers.get('authorization'))
      return new Promise(resolve => { answerPassword = resolve })
    },
  }
  for (const [name, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
    t.after(() => { if (previous) Object.defineProperty(globalThis, name, previous); else delete globalThis[name] })
  }
  const auth = load('auth.ts', name => name === './retry-after.mjs' ? retryAfter : isLocaleImport(name) ? localeModule : assert.fail(name))
  const { ConsoleTransport } = await import('../node_modules/@zhin.js/client/dist/transport/console-transport.js')
  const sdk = {
    createConsoleApp: () => ({}),
    createConsoleClient: options => ({ transport: new ConsoleTransport(options.transportConfig), connect() {} }),
  }
  const client = load('console-client.ts', name => ({
    '@zhin.js/client': sdk, './auth': auth, './rpc-reply-capture.mjs': replyCapture, './event-stream-status.mjs': eventStreamStatus,
  })[name] ?? assert.fail(name))
  const api = load('console-auth-api.ts', name => ({
    './auth': auth, './console-auth-model.mjs': authModel, './console-session.mjs': {}, './console-rpc': {},
  })[name] ?? assert.fail(name))
  auth.setApiBase('https://host.invalid')
  auth.setToken('old', persistent)
  t.after(() => client.resetConsoleClient())
  return { auth, api, events, passwordTokens, answerPassword: reply => answerPassword(reply), transport: client.getConsoleTransport() }
}

const readers = {
  apiFetch: s => s.auth.apiFetch('/api/x'),
  'SDK transport': s => s.transport.sendRequest({ type: 'x' }),
  '/auth/* call': s => s.api.listOwnTokens(),
}

for (const [name, read] of Object.entries(readers)) {
  test(`${name}: a 401 that overtakes the password reply does not lose the new session`, async t => {
    const s = await signedIn(t, { persistent: false })
    const change = s.api.changeOwnPassword('old-password', 'new-password-1')
    const other = Promise.allSettled([read(s), read(s)])
    await settle()
    assert.deepEqual(s.events, [])
    s.answerPassword(changed())
    assert.equal((await change).ok, true)
    await other
    assert.deepEqual(s.events, [])
    assert.equal(s.auth.getToken(), 'new')
    assert.equal(s.auth.isTokenPersistent(), false, 'keeps the storage chosen at sign-in')
    // The new session expires like any other.
    await Promise.allSettled([read(s)])
    assert.deepEqual(s.events, ['zhin:auth-required'])
    assert.equal(s.auth.getToken(), null)
  })

  test(`${name}: when no new session comes, the held 401 still asks to sign in, once`, async t => {
    const s = await signedIn(t)
    const change = s.api.changeOwnPassword('wrong', 'new-password-1')
    const other = Promise.allSettled([read(s), read(s)])
    await settle()
    s.answerPassword(new Response('bad gateway', { status: 502 }))
    assert.equal((await change).ok, false)
    await other
    assert.deepEqual(s.events, ['zhin:auth-required'])
    assert.equal(s.auth.getToken(), null)
  })
}

test('another tab that met the 401 first cleared the shared credential: the new session is still stored', async t => {
  const s = await signedIn(t)
  const change = s.api.changeOwnPassword('old-password', 'new-password-1')
  localStorage.removeItem('zhin_api_token')
  await settle()
  s.answerPassword(changed())
  await change
  assert.equal(s.auth.getToken(), 'new')
  assert.equal(s.auth.isTokenPersistent(), true)
})

test('signing out, or signing in elsewhere, while the password changes is not undone by the new session', async t => {
  const s = await signedIn(t)
  let change = s.api.changeOwnPassword('old-password', 'new-password-1')
  s.auth.notifyAuthRequired()
  await settle()
  s.answerPassword(changed())
  await change
  assert.equal(s.auth.getToken(), null)

  s.auth.setToken('old')
  change = s.api.changeOwnPassword('old-password', 'new-password-1')
  s.auth.setToken('someone-else')
  await settle()
  s.answerPassword(changed())
  await change
  assert.equal(s.auth.getToken(), 'someone-else')
})

test('a second change waits for the first and is sent with the session it got', async t => {
  const s = await signedIn(t)
  const first = s.api.changeOwnPassword('old-password', 'new-password-1')
  const second = s.api.changeOwnPassword('old-password', 'new-password-2')
  await settle()
  assert.deepEqual(s.passwordTokens, ['Bearer old'])
  s.answerPassword(changed())
  assert.equal((await first).ok, true)
  await settle()
  assert.deepEqual(s.passwordTokens, ['Bearer old', 'Bearer new'])
  s.answerPassword(unauthorized())
  assert.equal((await second).code, 'unauthorized')
  assert.equal(s.auth.getToken(), 'new')
  assert.deepEqual(s.events, [])
})

test('an SDK REST helper that signs out by itself leaves no credential behind the login page', async t => {
  const s = await signedIn(t)
  const { apiFetch } = await import('../node_modules/@zhin.js/client/dist/console-utils/remoteApi.js')
  const change = s.api.changeOwnPassword('old-password', 'new-password-1')
  await apiFetch('/api/x')
  assert.deepEqual(s.events, ['zhin:auth-required'])
  s.answerPassword(changed())
  await change
  assert.equal(s.auth.getToken(), null)
})
