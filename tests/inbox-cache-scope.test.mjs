import test from 'node:test'
import assert from 'node:assert/strict'
import { createInboxCacheAuthority, inboxCacheKeyRange, INBOX_CACHE_MAX_AGE_MS, selectInboxCache, staleInboxKeys } from '../console-ui/src/utils/inbox-cache-scope.mjs'

test('only the current host and credential identity reuse an opaque scope, with no credential returned', () => {
  let connection = { host: 'https://one.example/', credential: 'private-first-credential' }, serial = 0
  const authority = createInboxCacheAuthority(() => connection, () => `opaque-${++serial}`)
  const first = authority.current(); assert.equal(first, 'opaque-1'); assert.equal(authority.current(), first)
  assert.equal(JSON.stringify(first).includes('credential'), false)
  connection = { ...connection, host: 'https://two.example' }
  assert.equal(authority.active(first), false); const second = authority.current(); assert.equal(second, 'opaque-2')
  connection = { ...connection, credential: 'private-second-credential' }
  assert.equal(authority.active(second), false); assert.equal(authority.current(), 'opaque-3')
  connection = { ...connection, credential: '' }; assert.equal(authority.current(), undefined)
  connection = { host: 'https://one.example', credential: 'private-first-credential' }
  assert.equal(authority.current(), 'opaque-4'); assert.equal(authority.active(first), false)
})

test('cache reads fail closed without scope and do not hydrate legacy, other-host or other-identity rows', () => {
  const base = { adapter: 'icqq', endpoint_id: 'account', kind: 'message', updatedAt: 1 }
  const records = [{ ...base, scope: 'current' }, { ...base }, { ...base, scope: 'old-host' }, { ...base, scope: 'old-identity' }, { ...base, scope: 'current', endpoint_id: 'other' }]
  assert.deepEqual(selectInboxCache(records, undefined, 'icqq', 'account', 'message'), [])
  assert.deepEqual(selectInboxCache(records, 'current', 'icqq', 'account', 'message'), [records[0]])
  assert.deepEqual(selectInboxCache(records, 'current', 'icqq', 'account', 'request'), [])
})

test('current authenticated cache remains bounded and ordered without reintroducing old sessions on page reload', () => {
  const rows = Array.from({ length: 600 }, (_, updatedAt) => ({ scope: 'old-page', adapter: 'a', endpoint_id: 'b', kind: 'notice', updatedAt }))
  assert.equal(selectInboxCache(rows, 'old-page', 'a', 'b', 'notice').length, 500)
  assert.equal(selectInboxCache(rows, 'old-page', 'a', 'b', 'notice')[0].updatedAt, 599)
  assert.deepEqual(selectInboxCache(rows, 'new-page', 'a', 'b', 'notice'), [])
})

test('pruning keeps every row this tab can read, and recent rows of other tabs', () => {
  const now = 10 * INBOX_CACHE_MAX_AGE_MS
  const row = (id, extra) => ({ id, adapter: 'a', endpoint_id: 'b', kind: 'message', updatedAt: now, ...extra })
  const busy = Array.from({ length: 600 }, (_, index) => row(`busy-${index}`, { scope: 'tab', updatedAt: now - 600 + index }))
  const quiet = [row('quiet', { scope: 'tab', endpoint_id: 'other' }), row('sdk'), row('other-tab', { scope: 'tab-2' })]
  const old = [row('old', { scope: 'closed-tab', updatedAt: now - INBOX_CACHE_MAX_AGE_MS - 1 }), row('broken', { scope: 'tab-2', kind: 'notice', updatedAt: undefined })]
  const longOpen = row('long-open', { scope: 'tab', endpoint_id: 'slow', updatedAt: now - 2 * INBOX_CACHE_MAX_AGE_MS })
  const stale = new Set(staleInboxKeys([...busy, ...quiet, ...old, longOpen], now, 'tab'))
  assert.equal(stale.size, 102)
  const readable = selectInboxCache(busy, 'tab', 'a', 'b', 'message')
  assert.equal(readable.some(item => stale.has(item.id)), false, 'what a read returns is kept')
  assert.ok(stale.has('busy-0') && stale.has('old') && stale.has('broken'))
  for (const item of [...quiet, longOpen]) assert.equal(stale.has(item.id), false, item.id)
})

test('a read covers every row of its account and kind, and no other account', () => {
  const [from, to] = inboxCacheKeyRange('icqq', '1', 'message')
  const inside = id => id >= from && id <= to
  assert.ok(inside('icqq:1:message:1700000000000-abc123'))
  for (const id of ['icqq:12:message:1700000000000-abc123', 'icqq:1:notice:1700000000000-abc123', 'runtime:42']) assert.equal(inside(id), false, id)
})
