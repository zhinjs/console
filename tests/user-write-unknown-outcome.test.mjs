import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { USER_WRITE_SETTLE_MS, userWriteCheck } from '../console-ui/src/pages/access/user-write-outcome.mjs'

// Creating, renaming, binding, resetting or deleting a Console user that ran into an unknown outcome
// (a bare 504, a timeout) showed only 「请求失败（HTTP 504）」 and left the button clickable. User writes
// must lock and offer only 「核对」, like role writes.
const CJK = /[一-鿿]/u
const read = path => readFileSync(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')
const since = Date.UTC(2026, 11, 1, 12)
const later = since + USER_WRITE_SETTLE_MS
const binding = (role, scope = { kind: 'global' }) => ({ role, scope })
const user = (username, extra = {}) => ({ id: `id-${username}`, username, displayName: username, disabled: false, bindings: [], passwordChangedAt: 100, ...extra })
const check = (users, plan, now, locale = 'zh-CN') => userWriteCheck({ users }, { since, ...plan }, locale, now)
const state = result => [result.applied, result.settled]

test('「核对」 a create: the same user is there, a different namesake, or nothing yet', () => {
  const plan = { action: 'create', username: 'carol', displayName: 'Carol', bindings: [binding('viewer')] }
  const same = user('carol', { displayName: 'Carol', bindings: [binding('viewer')] })
  assert.deepEqual(state(check([same], plan, since + 1000)), [true, true])
  // The Host inserts the user before its bindings, so an early difference decides nothing.
  const partial = user('carol', { displayName: 'Carol' })
  assert.deepEqual(state(check([partial], plan, since + 1000)), [false, false])
  assert.deepEqual(state(check([partial], plan, later)), [true, true])
  assert.match(check([partial], plan, later).text, /不同/)
  assert.deepEqual(state(check([], plan, since + 5000)), [false, false])
  assert.match(check([], plan, since + 5000).text, /25 秒后再核对/)
  assert.deepEqual(state(check([], plan, later)), [false, true])
  assert.match(check([], plan, later).text, /可以重新创建/)
  // Listed before the create: the Host refused it, and that user keeps its own password.
  const existed = check([same], { ...plan, existed: true }, since)
  assert.deepEqual(state(existed), [false, true])
  assert.match(existed.text, /创建没有执行/)
  assert.doesNotMatch(check([same], { ...plan, existed: true }, since, 'en').text, CJK)
})

test('「核对」 a change to an existing user', () => {
  const before = user('alice', { bindings: [binding('viewer')] })
  const cases = [
    [{ action: 'profile', displayName: 'Alice' }, { displayName: 'Alice' }, /可以重新保存/],
    [{ action: 'bindings', bindings: [binding('support', { kind: 'adapter', key: 'qq' })] }, { bindings: [binding('support', { kind: 'adapter', key: 'qq' })] }, /可以重新保存/],
    [{ action: 'password', passwordChangedAt: 100 }, { passwordChangedAt: 200 }, /可以重新重置/],
  ]
  for (const [write, after, retry] of cases) {
    const plan = { id: 'id-alice', username: 'alice', ...write }
    assert.deepEqual(state(check([{ ...before, ...after }], plan, since)), [true, true], write.action)
    assert.deepEqual(state(check([before], plan, since + 1000)), [false, false], write.action)
    const unchanged = check([before], plan, later)
    assert.deepEqual(state(unchanged), [false, true], write.action)
    assert.match(unchanged.text, retry)
    // Gone, even with a new user of that name: there is nothing left to save.
    const gone = check([user('alice', { id: 'id-new', ...after })], plan, since)
    assert.deepEqual([...state(gone), gone.gone], [false, true, true], write.action)
  }
})

test('「核对」 a delete goes by id', () => {
  const plan = { action: 'delete', id: 'id-alice', username: 'alice' }
  assert.deepEqual(state(check([user('alice', { id: 'id-new' })], plan, since)), [true, true])
  assert.deepEqual(state(check([user('alice')], plan, since + 1000)), [false, false])
  assert.deepEqual(state(check([user('alice')], plan, later)), [false, true])
  assert.match(check([user('alice')], plan, later).text, /可以重新删除/)
})

test('a reply without a user list decides nothing; every text is translated', () => {
  assert.throws(() => userWriteCheck({}, { action: 'delete', username: 'alice', since }))
  assert.throws(() => userWriteCheck(null, { action: 'delete', username: 'alice', since }))
  const existing = { id: 'id-alice', username: 'alice', passwordChangedAt: 100, displayName: 'x', bindings: [binding('owner')] }
  for (const action of ['create', 'profile', 'bindings', 'password', 'delete']) {
    const plan = action === 'create' ? { ...existing, id: undefined, action } : { ...existing, action }
    for (const users of [[], [user('alice')], [user('alice', { displayName: 'x', bindings: [binding('owner')], passwordChangedAt: 200 })]]) {
      for (const now of [since, later]) assert.doesNotMatch(check(users, plan, now, 'en').text, CJK, action)
    }
  }
})

test('the users page locks every user write on an unknown outcome and offers a read-only 「核对」', () => {
  const source = read('pages/access/users.tsx')
  for (const action of ['create', 'profile', 'bindings', 'password']) assert.match(source, new RegExp(`if \\(tokenCreateUnknown\\(caught\\)\\) onUnknown\\(\\{ action: '${action}'`), action)
  assert.match(source, /if \(tokenCreateUnknown\(caught\)\) \{ holdWrite\(\{ action: 'delete'/)
  assert.equal(source.match(/disabled=\{busy \|\| !roles\.loaded\}/g)?.length, 3, '新建 ×2, 角色')
  assert.match(source, /const busy = receiptBlocksActions\(receipt\.state\) \|\| hold !== null/)
  assert.equal(source.match(/held=\{holdState\} onUnknown=\{holdWrite\}/g)?.length, 4)
  assert.equal(source.match(/size="sm"(?: variant="destructive-solid"| onClick=\{\(\) => void save\(\)\})? disabled=\{saving \|\| Boolean\(held\)\}/g)?.length, 4, 'every submit button')
  const body = source.slice(source.indexOf('const check = async'), source.indexOf('const holdState'))
  assert.doesNotMatch(body, /USERS_(?!LIST)|BINDINGS_SET/, '「核对」 never writes')
  assert.match(body, /value === current \? null : value/, 'a stale check never clears a newer hold')
})

test('a delete being sent keeps its confirmation open', () => {
  for (const [page, type] of [['users', 'USERS_DELETE'], ['roles', 'ROLES_DELETE']]) {
    const source = read(`pages/access/${page}.tsx`)
    assert.match(source, /const close = \(\) => \{ if \(!deleting\.current\) setPending\(null\) \}/, page)
    assert.match(source, new RegExp(`deleting\\.current = true\\s*try \\{\\s*await iamRequest\\(IAM_RPC\\.${type}[\\s\\S]*?finally \\{\\s*deleting\\.current = false`), page)
  }
})

test('a changed filter starts over instead of keeping the rows of the previous one', () => {
  const audit = read('pages/access/audit.tsx')
  assert.match(audit, /const loaded = read\?\.key === filterKey/)
  assert.match(audit, /const entries = loaded \? read\.entries : NO_ENTRIES/)
})

test('the plugin page reads its permission catalogue as a checked listing', () => {
  assert.match(read('pages/plugin-detail.tsx'), /readPluginPermissionCatalog\(await iamRead\(IAM_RPC\.ROLES_LIST/)
})
