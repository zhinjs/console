import test from 'node:test'
import assert from 'node:assert/strict'
import * as caps from '../console-ui/src/utils/host-capabilities.mjs'
import * as attention from '../console-ui/src/pages/attention/attention-model.mjs'
import { statusFromError } from '../console-ui/src/components/status-state-model.mjs'
import { auditReasonLabel } from '../console-ui/src/pages/access/access-model.mjs'
import { isUnsupportedRpcError } from '../console-ui/src/utils/console-auth-model.mjs'

const t = message => message
const reply = (rpc, complete = true) => ({ status: 'ok', data: { version: 1, rpc, features: ['rpc.unknown-code'], complete } })
const fallbackInput = async () => ({ stats: { endpoints: { total: 1, online: 1 } }, errorLogs: 0, warningLogs: 0 })
const unknownRpc = Object.assign(new Error('RPC "attention.list" 不存在'), { details: { serverCode: 'unknown_rpc', httpStatus: 404 } })

test('capability replies are parsed defensively', () => {
  assert.equal(caps.parseHostCapabilities(null), null)
  assert.equal(caps.parseHostCapabilities({ rpc: [] }), null)
  const parsed = caps.parseHostCapabilities({ version: 1, rpc: ['ping', 'attention.list', 3, '<x>'], features: ['gateway'], complete: false })
  assert.deepEqual([...parsed.rpc], ['ping', 'attention.list'])
  assert.deepEqual([...parsed.features], ['gateway'])
  assert.equal(parsed.complete, false)
})

test('a complete reply decides support; the Host is read once', async () => {
  let reads = 0
  const state = caps.createHostCapabilities({ read: async () => { reads += 1; return reply(['ping']) } })
  assert.equal(state.supports('attention.list'), 'unknown')
  await state.ensure()
  await state.ensure()
  assert.equal(reads, 1)
  assert.equal(state.supports('ping'), 'yes')
  assert.equal(state.supports('attention.list'), 'no')
  assert.equal(state.legacy, false)
})

test('an incomplete reply only confirms what it lists and is read again later', async () => {
  let now = 0
  let reads = 0
  const state = caps.createHostCapabilities({ read: async () => { reads += 1; return reply(['gateway.instance.status'], false) }, now: () => now, retryMs: 1000 })
  await state.ensure()
  assert.equal(state.supports('attention.list'), 'unknown')
  await state.ensure()
  assert.equal(reads, 1)
  now = 1000
  await state.ensure()
  assert.equal(reads, 2)
})

test('an older Host without the capability read: try, then stop after unknown_rpc for the session', async () => {
  let reads = 0
  const state = caps.createHostCapabilities({ read: async () => { reads += 1; return { status: 'missing' } } })
  await state.ensure()
  await state.ensure()
  assert.equal(reads, 1)
  assert.equal(state.legacy, true)
  assert.equal(state.supports('attention.list'), 'unknown')
  state.markUnsupported('attention.list')
  assert.equal(state.supports('attention.list'), 'no')
  // A failed read (network, 5xx) is retried later rather than treated as an older Host.
  let now = 0
  const flaky = caps.createHostCapabilities({ read: async () => { throw new Error('Failed to fetch') }, now: () => now, retryMs: 10 })
  await flaky.ensure()
  assert.equal(flaky.legacy, false)
  assert.equal(flaky.supports('ping'), 'unknown')
})

test('unknown RPC errors are recognized, old and new', () => {
  assert.equal(caps.isUnknownRpcError(unknownRpc), true)
  assert.equal(caps.isUnknownRpcError(Object.assign(new Error('x'), { details: { serverCode: 'unmapped' } })), true)
  assert.equal(caps.isUnknownRpcError(new Error('RPC "attention.list" 未登记权限')), true)
  assert.equal(caps.isUnknownRpcError(new Error('Unknown RPC type: attention.list')), true)
  assert.equal(caps.isUnknownRpcError(Object.assign(new Error('缺少权限 status.view'), { details: { serverCode: 'forbidden' } })), false)
  assert.equal(caps.isUnknownRpcError(new Error('Failed to fetch')), false)
  assert.equal(isUnsupportedRpcError(unknownRpc), true)
  assert.equal(statusFromError(unknownRpc).kind, 'unsupported')
})

test('loadAttention does not send attention.list to a Host whose capabilities lack it', async () => {
  const state = caps.createHostCapabilities({ read: async () => reply(['ping']) })
  let requests = 0
  const load = await attention.loadAttention({
    request: async () => { requests += 1; throw new Error('must not be sent') },
    loadFallback: fallbackInput,
    capabilities: state,
  })
  assert.equal(requests, 0)
  assert.equal(load.mode, 'fallback')
})

test('loadAttention asks a Host that lists attention.list', async () => {
  const state = caps.createHostCapabilities({ read: async () => reply(['attention.list']) })
  const load = await attention.loadAttention({
    request: async () => ({ items: [], generatedAt: null }),
    loadFallback: async () => { throw new Error('not used') },
    capabilities: state,
  })
  assert.equal(load.mode, 'host')
})

test('loadAttention stops polling attention.list after an older Host refuses it (one request per session)', async () => {
  const state = caps.createHostCapabilities({ read: async () => ({ status: 'missing' }) })
  for (const refusal of [unknownRpc, Object.assign(new Error('RPC "attention.list" 未登记权限'), { details: { serverCode: 'unmapped' } })]) {
    const session = caps.createHostCapabilities({ read: async () => ({ status: 'missing' }) })
    let requests = 0
    const options = {
      request: async () => { requests += 1; throw refusal },
      loadFallback: fallbackInput,
      readInstanceHealth: async () => ({ state: 'running', ready: true }),
      capabilities: session,
    }
    assert.equal((await attention.loadAttention(options)).mode, 'fallback')
    assert.equal((await attention.loadAttention(options)).mode, 'fallback')
    assert.equal((await attention.loadAttention(options)).mode, 'fallback')
    assert.equal(requests, 1)
  }
  // While the instance is still starting the refusal says nothing about the Host: keep asking.
  let requests = 0
  const starting = {
    request: async () => { requests += 1; throw unknownRpc },
    loadFallback: fallbackInput,
    readInstanceHealth: async () => ({ state: 'starting', ready: false }),
    capabilities: state,
  }
  assert.equal((await attention.loadAttention(starting)).mode, 'instance-not-ready')
  assert.equal((await attention.loadAttention(starting)).mode, 'instance-not-ready')
  assert.equal(requests, 2)
})

test('audit refusals show a localized reason', () => {
  assert.equal(auditReasonLabel({ type: 'x', reason: 'insufficient_permission' }, t), '缺少所需权限')
  assert.equal(auditReasonLabel({ reason: 'unmapped_permission' }, t), 'Host 未给这个请求登记权限')
  assert.equal(auditReasonLabel({ reason: 'scope_denied' }, t), '权限不覆盖这个适配器或账号')
  assert.equal(auditReasonLabel({ reason: 'future_reason' }, t), 'future_reason')
  assert.equal(auditReasonLabel({ type: 'x' }, t), null)
  assert.equal(auditReasonLabel(null, t), null)
})
