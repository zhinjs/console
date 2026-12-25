// The marketplace opens the welcome use case's package from an effect that depends on `reset`. When
// `reset` changed on every render, the effect ran again after each of its own state updates and the
// page requested the use cases and the package detail about 200 times a second.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as receiptModel from '../console-ui/src/components/action-receipt-model.mjs'
import { runtime, compileView } from './helpers/database-view-fixture.mjs'

const url = new URL('../console-ui/src/pages/PackageAction.tsx', import.meta.url)

function mount(render) {
  const r = runtime()
  const calls = []
  const receipt = { state: { phase: 'idle' } }
  const module = compileView(readFileSync(url, 'utf8'), {
    react: { ...r.hooks },
    // As the real hooks do: a new object on every render, around stable functions.
    '../components/ActionReceipt': {
      ActionReceipt: 'action-receipt',
      useActionReceipt: () => ({ state: receipt.state, reset: () => calls.push('receipt.reset'), cancel: () => calls.push('receipt.cancel'), prepare() {} }),
    },
    '../components/action-receipt-model.mjs': receiptModel,
    '../components/AnsiText': { AnsiLines: 'ansi-lines' },
    '../components/StatusState': { StatusState: 'status-state' },
    './ops/gateway-model.mjs': { GATEWAY_RPC: {}, readPackageList: value => value, readPackagePlan: value => value },
    './ops/ops-components': { TransactionProgress: 'transaction-progress' },
    './ops/plugin-declare': { ConfigurationNeedsPanel: 'configuration-needs' },
    './ops/use-gateway': {
      gatewayRequest: async () => ({}),
      useGatewayTransaction: () => ({ running: false, progress: {}, reset: () => calls.push('transaction.reset') }),
    },
    './plugin-package-model.mjs': {},
  }, url)
  r.mount(() => render(module.usePackageAction(), r.hooks))
  return { r, calls, receipt }
}

test('an effect that depends on reset runs once although it updates state', async () => {
  let opened = 0
  const view = mount((action, { useEffect, useState }) => {
    const [, setDetail] = useState(null)
    useEffect(() => { opened++; action.reset(); setDetail({}) }, [action.reset])
    return null
  })
  await view.r.settle()
  assert.equal(opened, 1)
})

test('reset acts on the current receipt: an unknown outcome is kept', () => {
  let action
  const view = mount(value => { action = value; return null })
  const { reset } = action
  view.receipt.state = { phase: 'unknown' }
  view.r.render()
  reset()
  assert.deepEqual(view.calls, [])
  view.receipt.state = { phase: 'succeeded' }
  view.r.render()
  reset()
  assert.deepEqual(view.calls, ['receipt.reset', 'receipt.cancel', 'transaction.reset'])
})
