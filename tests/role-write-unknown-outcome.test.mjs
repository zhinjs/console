import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { ROLE_WRITE_SETTLE_MS, roleWriteCheck, roleWriteUnknown } from '../console-ui/src/pages/access/role-write-outcome.mjs'
import { readIamReply } from '../console-ui/src/pages/access/iam-request.mjs'

// #64 `role-write-unknown-outcome`: creating, editing or deleting a Console role that ran into an
// unknown outcome (504 instance_timeout, requestOutcome 'unknown') showed 「实例不可用……建议 5 秒后重试」
// and allowed a direct retry; a replayed create could be refused as 「角色名已存在」 with no sign the
// first one had worked. Role writes must lock and offer only 「核对」.
const CJK = /[一-鿿]/u
const source = readFileSync(new URL('../console-ui/src/pages/access/roles.tsx', import.meta.url), 'utf8')
const replied = (status, json) => { try { readIamReply(status, json, text => text) } catch (error) { return error } }
const role = (name, extra = {}) => ({ id: `id-${name}`, name, description: '', permissions: [], builtin: false, ...extra })

test('a role write without a trustworthy answer may have been applied', () => {
  assert.equal(roleWriteUnknown(replied(504, { success: false, code: 'instance_timeout', error: 'timeout', requestOutcome: 'unknown' })), true)
  assert.equal(roleWriteUnknown(new TypeError('Failed to fetch')), true)
  assert.equal(roleWriteUnknown(replied(504, null)), true, 'a bare proxy 504')
  assert.equal(roleWriteUnknown(replied(503, { success: false, code: 'instance_unavailable', error: 'down', requestOutcome: 'not-dispatched' })), false)
  assert.equal(roleWriteUnknown(replied(409, { success: false, code: 'conflict', error: 'role exists' })), false)
  assert.equal(roleWriteUnknown(replied(403, { success: false, code: 'forbidden', error: 'no' })), false)
})

test('「核对」 a create: the same role is there, a different namesake, or nothing yet', () => {
  const since = Date.UTC(2026, 11, 1, 12)
  const later = since + ROLE_WRITE_SETTLE_MS
  const plan = { action: 'create', name: 'support', description: '客服', permissions: ['b', 'a'], since }
  const same = roleWriteCheck({ roles: [role('support', { description: '客服', permissions: ['a', 'b'] })] }, plan, 'zh-CN', since + 1000)
  assert.deepEqual([same.applied, same.settled], [true, true])
  const other = roleWriteCheck({ roles: [role('support', { permissions: ['a'] })] }, plan, 'zh-CN', later)
  assert.deepEqual([other.applied, other.settled], [true, true])
  assert.match(other.text, /不同/)
  const early = roleWriteCheck({ roles: [] }, plan, 'zh-CN', since + 5000)
  assert.deepEqual([early.applied, early.settled], [false, false])
  assert.match(early.text, /25 秒后再核对/)
  const none = roleWriteCheck({ roles: [] }, plan, 'zh-CN', later)
  assert.deepEqual([none.applied, none.settled], [false, true])
  assert.match(none.text, /可以重新创建/)
  assert.doesNotMatch(roleWriteCheck({ roles: [] }, plan, 'en', later).text, CJK)
  assert.doesNotMatch(roleWriteCheck({ roles: [] }, plan, 'en', since).text, CJK)
})

test('「核对」 an update or a delete', () => {
  const since = Date.UTC(2026, 11, 1, 12)
  const later = since + ROLE_WRITE_SETTLE_MS
  const update = { action: 'update', id: 'id-ops', name: 'ops', description: 'new', permissions: ['x'], since }
  assert.equal(roleWriteCheck({ roles: [role('ops', { description: 'new', permissions: ['x'] })] }, update, 'zh-CN', since).applied, true)
  assert.equal(roleWriteCheck({ roles: [role('ops', { description: 'old' })] }, update, 'zh-CN', since + 1000).settled, false)
  const unchanged = roleWriteCheck({ roles: [role('ops', { description: 'old' })] }, update, 'zh-CN', later)
  assert.deepEqual([unchanged.applied, unchanged.settled], [false, true])
  assert.match(unchanged.text, /可以重新保存/)
  assert.deepEqual([roleWriteCheck({ roles: [] }, update, 'zh-CN', since).applied, roleWriteCheck({ roles: [] }, update, 'zh-CN', since).settled], [false, true])
  const remove = { action: 'delete', id: 'id-ops', name: 'ops', since }
  assert.equal(roleWriteCheck({ roles: [] }, remove, 'zh-CN', since).applied, true)
  assert.equal(roleWriteCheck({ roles: [role('ops')] }, remove, 'zh-CN', since + 1000).settled, false)
  const still = roleWriteCheck({ roles: [role('ops')] }, remove, 'zh-CN', later)
  assert.deepEqual([still.applied, still.settled], [false, true])
  assert.match(still.text, /可以重新删除/)
  for (const plan of [update, remove]) for (const roles of [[], [role('ops')]]) {
    assert.doesNotMatch(roleWriteCheck({ roles }, plan, 'en', later).text, CJK)
    assert.doesNotMatch(roleWriteCheck({ roles }, plan, 'en', since + 1000).text, CJK)
  }
  // An edited role that is gone: settled, and the editor has nothing to save.
  assert.equal(roleWriteCheck({ roles: [] }, update, 'zh-CN', later).gone, true)
  // A delete is checked by id alone: a namesake created since is another role.
  const replaced = roleWriteCheck({ roles: [role('ops', { id: 'id-new' })] }, remove, 'zh-CN', later)
  assert.deepEqual([replaced.applied, replaced.settled], [true, true])
  // A reply without a role list decides nothing.
  assert.throws(() => roleWriteCheck({}, remove))
  assert.throws(() => roleWriteCheck(null, update))
})

test('the roles page locks every role write on an unknown outcome and offers a read-only 「核对」', () => {
  assert.match(source, /if \(roleWriteUnknown\(caught\)\) \{[^}]*?onUnknown\(/)
  assert.match(source, /if \(roleWriteUnknown\(caught\)\) \{ setHold\(\{ action: 'delete'/)
  assert.match(source, /disabled=\{saving \|\| Boolean\(held\)\}/)
  for (const label of ['新建角色', '编辑', '复制', '删除']) {
    assert.ok(source.split(`i18n.t("${label}")`).length > 1, label)
  }
  assert.equal(source.match(/disabled=\{locked(?: \|\| !state\.loaded)?\}/g)?.length, 5, '新建 ×2, 编辑, 复制, 删除')
  assert.match(source, /kind="unknown" error=\{hold\.error\} onVerify=/)
  const check = source.slice(source.indexOf('const check = async'), source.indexOf('const holdState'))
  assert.match(check, /const reply = await iamRequest<unknown>\(IAM_RPC\.ROLES_LIST, \{\}, i18n\.t\)\s*const result = roleWriteCheck\(reply/)
  assert.doesNotMatch(check, /ROLES_(CREATE|UPDATE|DELETE)/, '「核对」 never writes')
  assert.match(check, /value === current \? null : value/, 'a stale check never clears a newer hold')
  assert.match(check, /if \(result\.applied \|\| result\.gone\) setPending/)
  // Not applied with the editor closed: it reopens with the draft that was sent.
  assert.match(check, /setPending\(value => value \?\? \{ kind: 'edit', role, draft \}\)/)
  // The settle wait counts from the failure, not from when the request was sent.
  assert.match(source, /if \(roleWriteUnknown\(caught\)\) \{\s*\/\/[^\n]*\n\s*const since = Date\.now\(\)/)
  assert.match(source, /since: Date\.now\(\), error: caught/)
  // The draft cannot change while held (the check compares the snapshot taken at the failure).
  assert.match(source, /<PermissionChecklist[^>]*disabled=\{saving \|\| Boolean\(held\)\}/)
})
