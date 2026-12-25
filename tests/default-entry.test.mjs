import test from 'node:test'
import assert from 'node:assert/strict'
import { consoleEntryFromAnswer, resolveConsoleEntry } from '../console-ui/src/bootstrap/default-entry.mjs'
import { createHostRegistration } from '../console-ui/src/bootstrap/host-registration.mjs'

test('hosts without Sandbox keep the management home, including failed or empty entry loads', () => {
  assert.equal(resolveConsoleEntry([]), '/dashboard')
  assert.equal(resolveConsoleEntry([{ path: '/dashboard' }, { path: '/agent/sessions' }]), '/dashboard')
  assert.equal(resolveConsoleEntry([{ path: '/sandbox/settings' }]), '/dashboard')
})

test('a registered Chat or legacy Sandbox becomes the entry without replacing explicit management routes', () => {
  const chatRoutes = [{ path: '/dashboard' }, { path: '/chat', requiredPermissions: ['existing-permission'] }]
  assert.equal(resolveConsoleEntry(chatRoutes), '/chat')
  assert.deepEqual(chatRoutes[1].requiredPermissions, ['existing-permission'])
  assert.equal(chatRoutes[0].path, '/dashboard')

  const bothRoutes = [{ path: '/dashboard' }, { path: '/sandbox' }, { path: '/chat' }]
  assert.equal(resolveConsoleEntry(bothRoutes), '/chat')

  const legacyRoutes = [{ path: '/dashboard' }, { path: '/sandbox', requiredPermissions: ['existing-permission'] }]
  assert.equal(resolveConsoleEntry(legacyRoutes), '/sandbox')
})

test('entry follows the active Host registration and ignores pages arriving from an old Host', () => {
  let routes = [{ path: '/dashboard' }]
  const registration = createHostRegistration({
    readRoutes: () => routes,
    addRoute: route => { routes = [...routes.filter(item => item.path !== route.path), route] },
    removeRoute: path => { routes = routes.filter(item => item.path !== path) },
    addTool: () => 'unused',
  })
  const oldHost = registration.capture()
  assert.equal(resolveConsoleEntry(routes), '/dashboard')
  oldHost.addRoute({ path: '/chat' })
  assert.equal(resolveConsoleEntry(routes), '/chat')

  registration.reset()
  assert.equal(resolveConsoleEntry(routes), '/dashboard')
  oldHost.addRoute({ path: '/chat' })
  assert.equal(resolveConsoleEntry(routes), '/dashboard')
  registration.capture().addRoute({ path: '/chat' })
  assert.equal(resolveConsoleEntry(routes), '/chat')
})

test('the start page is known from /entries alone unless a plugin may add a chat page', () => {
  const routes = [{ path: '/dashboard' }, { path: '/chat', meta: { hideInMenu: true } }]
  assert.equal(consoleEntryFromAnswer(routes, { entries: [{ id: 'rss', route: '/rss' }] }), '/dashboard')
  assert.equal(consoleEntryFromAnswer(routes, { entries: [] }), '/dashboard')
  assert.equal(consoleEntryFromAnswer(routes, []), '/dashboard', 'a bare empty list (Array.prototype.entries is a function)')
  assert.equal(consoleEntryFromAnswer(routes, { entries: [{ id: 'sandbox', route: '/sandbox' }] }), null)
  assert.equal(consoleEntryFromAnswer(routes, { entries: [{ id: 'chat', route: '/chat' }] }), null)
  assert.equal(consoleEntryFromAnswer(routes, { entries: [{ id: 'old' }] }), null, 'an entry that does not name its page')
  assert.equal(consoleEntryFromAnswer([{ path: '/chat' }], { entries: [] }), null)
})
