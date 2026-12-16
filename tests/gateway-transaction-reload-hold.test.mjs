// zhinjs/zhin: a dependency transaction restarts the instance, whose new generation broadcasts
// `hmr:reload`; the page used to reload mid-transaction and lose the receipt (result, failure
// reason, 需要配置 cards). The shared transaction runner holds the reload until the result is dismissed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runtime, compileView } from './helpers/database-view-fixture.mjs'

const url = new URL('../console-ui/src/pages/ops/use-gateway.ts', import.meta.url)
const source = readFileSync(url, 'utf8')

function mount({ holdReload, reply, keep = true }) {
  const r = runtime()
  const holds = []
  const transport = {
    onConsoleEvent: () => () => undefined,
    ...(holdReload === false ? {} : {
      holdReload() {
        const hold = { released: 0 }
        holds.push(hold)
        return () => { hold.released++ }
      },
    }),
  }
  const module = compileView(source, {
    react: { ...r.hooks },
    '../../utils/auth': { apiFetch: async () => ({ status: 200, json: async () => reply(), headers: { get: () => null } }) },
    '../../utils/console-client': { getConsoleTransport: () => transport },
    '../../hooks/visible-polling.mjs': { startVisiblePolling: () => () => undefined },
    './gateway-model.mjs': {
      EMPTY_PROGRESS: { result: null }, GATEWAY_PACKAGES_PROGRESS: 'gateway.packages.progress',
      GatewayRequestError: class extends Error {}, gatewayErrorKind: () => null,
      gatewayRequestBody: (type, data) => ({ type, data }), readGatewayReply: (_status, json) => json.data,
      readTransactionResult: value => value, reducePackageProgress: previous => previous,
    },
  }, url)
  let hook
  r.mount(() => { hook = module.useGatewayTransaction(keep ? { keepPageUntilReset: true } : undefined); return null })
  return { r, holds, get hook() { return hook } }
}

test('a transaction holds the page reload until its result is dismissed', async () => {
  const view = mount({ reply: () => ({ data: { id: 't1', operation: 'install', status: 'rolledBack', error: 'boom' } }) })
  const outcome = await view.hook.run('gateway.packages.install', { packages: ['x'] })
  await view.r.settle()
  assert.equal(outcome.result.error, 'boom')
  assert.equal(view.holds.length, 1)
  assert.equal(view.holds[0].released, 0, 'the receipt is still on screen after the result')
  view.hook.reset()
  assert.equal(view.holds[0].released, 1, 'dismissing the result lets a deferred reload happen')
  view.hook.reset()
  assert.equal(view.holds[0].released, 1)
})

test('a second transaction takes its hold before releasing the first', async () => {
  const view = mount({ reply: () => ({ data: { id: 't', operation: 'install', status: 'succeeded' } }) })
  await view.hook.run('gateway.packages.install', { packages: ['x'] })
  const second = view.hook.run('gateway.packages.install', { packages: ['y'] })
  const releasedBeforeSecondHold = view.holds.length === 2 ? view.holds[0].released : -1
  await second
  assert.equal(releasedBeforeSecondHold, 1)
  assert.equal(view.holds.length, 2)
  assert.equal(view.holds[1].released, 0)
})

test('without a receipt the hold ends with the transaction', async () => {
  const view = mount({ keep: false, reply: () => ({ data: { id: 't', operation: 'reinstall', status: 'succeeded' } }) })
  const pending = view.hook.run('gateway.packages.reinstall', {})
  assert.equal(view.holds[0].released, 0, 'held while the transaction runs')
  await pending
  assert.equal(view.holds[0].released, 1)
})

test('the plugin package receipt keeps the page until dismissed', () => {
  assert.match(readFileSync(new URL('../console-ui/src/pages/PackageAction.tsx', import.meta.url), 'utf8'), /useGatewayTransaction\(\{ keepPageUntilReset: true \}\)/u)
})

test('an older client without holdReload still runs transactions', async () => {
  const view = mount({ holdReload: false, reply: () => ({ data: { id: 't', operation: 'install', status: 'succeeded' } }) })
  const outcome = await view.hook.run('gateway.packages.install', { packages: ['x'] })
  assert.equal(outcome.result.status, 'succeeded')
  view.hook.reset()
})

test('leaving the page releases the hold', () => {
  assert.match(source, /useEffect\(\(\) => release, \[release\]\)/u)
})
