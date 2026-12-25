import assert from 'node:assert/strict'
import test from 'node:test'
import { readInboxRows } from '../console-ui/src/pages/endpoint-detail/inbox-rows.mjs'
import { resetConsoleAccess, setConsoleAccess } from '../console-ui/src/utils/console-access.mjs'

// A role without `ops.database.read` (operator) saw 「暂无消息」 under conversations that have messages.

const account = { adapter: 'napcat', endpointId: 'bot', pageSize: 200 }
const message = (overrides = {}) => ({
  adapter: 'napcat', endpointKey: 'bot', content: '你好', timestamp: 5, sender: { id: '1', name: '小明' },
  channel: { id: '100', type: 'group', name: '测试群', parent: { type: 'guild', id: 'g' } }, ...overrides,
})

test('reads the table when the principal may', async () => {
  const calls = []
  const read = await readInboxRows(async body => { calls.push(body); return { rows: [{ channel_id: '1' }] } }, account)
  assert.deepEqual(read, { rows: [{ channel_id: '1' }], complete: true })
  assert.deepEqual(calls.map(call => call.type), ['db:select'])
  assert.deepEqual(calls[0].where, { adapter: 'napcat', endpoint_id: 'bot' })
  assert.deepEqual(calls[0].orderBy, { column: 'created_at', direction: 'desc' }, 'the newest rows are the previews')
  assert.equal((await readInboxRows(async () => ({ rows: [{}], total: 900 }), account)).complete, false)
})

test('without ops.database.read it reads inbox.recent and keeps this account only', async t => {
  setConsoleAccess({ permissions: ['endpoint.view'] })
  t.after(resetConsoleAccess)
  const calls = []
  const read = await readInboxRows(async body => { calls.push(body); return { messages: [message(), message({ endpointKey: 'other' }), message({ adapter: 'qq' })], inboxEnabled: true } }, account)
  assert.deepEqual(calls, [{ type: 'inbox.recent', limit: 100 }])
  assert.deepEqual(read, { complete: true, rows: [{
    channel_id: '100', channel_type: 'group', channel_name: '测试群', channel_parent_type: 'guild', channel_parent_id: 'g',
    sender_name: '小明', content: '你好', created_at: 5,
  }] })
})

test('a full page or a failed read is not complete, so nobody is told there are no messages', async () => {
  const refused = type => async body => {
    if (body.type === 'db:select' || type === 'all') throw new Error('缺少权限')
    return { messages: Array.from({ length: 100 }, () => message({ endpointKey: 'busy' })) }
  }
  assert.deepEqual(await readInboxRows(refused(), account), { rows: [], complete: false })
  assert.deepEqual(await readInboxRows(refused('all'), account), { rows: [], complete: false })
  const disabled = async body => { if (body.type === 'db:select') throw new Error('no table'); return { messages: [], inboxEnabled: false } }
  assert.equal((await readInboxRows(disabled, account)).complete, false, 'a Host without an inbox knows nothing')
})
