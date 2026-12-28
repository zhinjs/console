// `chat-people-unknown-outcome`: rename / split / merge, block / unblock, 设为全局 owner and a new bind
// code that ran into a timeout showed the raw error as a plain failure, kept the dialog open and the
// list stale, so the user sent the write again. Merge, split and owner move or grant roles.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { CHAT_WRITE_SETTLE_MS, blockWriteCheck, chatWriteUnknown, memberWriteCheck, ownerWriteCheck } from '../console-ui/src/scope/chat-write-outcome.mjs'
import { principalsListPlan, readBindCode, readPrincipal } from '../console-ui/src/scope/chat-identity-model.mjs'
import { blocksListRequests } from '../console-ui/src/scope/chat-blocks-model.mjs'
import { translate } from '../console-ui/src/i18n/locale.mjs'

const CJK = /[一-鿿]/u
const since = Date.UTC(2026, 11, 28)
const soon = since + 5000
const later = since + CHAT_WRITE_SETTLE_MS
const ok = value => ({ status: 'fulfilled', value })
const failed = { status: 'rejected', reason: new Error('down') }
const source = path => readFileSync(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')

const qq = { adapter: 'qq', userId: '1' }, tg = { adapter: 'tg', userId: '2' }, other = { adapter: 'qq', userId: '3' }
const person = (id, identities, displayName) => ({ id, identities, roles: [], ...(displayName ? { displayName } : {}) })
const ann = readPrincipal(person('cp_ann', [qq, tg], 'Ann')), bob = readPrincipal(person('cp_bob', [other], 'Bob'))
const everywhere = principalsListPlan([])
const members = (plan, principals, now, locale) => memberWriteCheck(everywhere, [ok({ principals })], { since, ...plan }, locale, now)
const flags = ({ applied, settled }) => [applied, settled]
const APPLIED = [true, true], WAIT = [false, false], NOT = [false, true]

test('only an answer that says so means the write did not run', () => {
  const error = details => Object.assign(new Error('x'), { details })
  assert.equal(chatWriteUnknown(error({ transport: 'timeout' })), true)
  assert.equal(chatWriteUnknown(error({ transport: 'invalid-response' })), true)
  assert.equal(chatWriteUnknown(error({ serverCode: 'instance_timeout', httpStatus: 504, requestOutcome: 'unknown' })), true)
  assert.equal(chatWriteUnknown(error({ httpStatus: 502, transport: 'refused' })), true)
  assert.equal(chatWriteUnknown(error({ serverCode: 'target-owner', httpStatus: 409 })), false)
  assert.equal(chatWriteUnknown(error({ serverCode: 'instance_unavailable', httpStatus: 503, requestOutcome: 'not-dispatched' })), false)
  let malformed
  try { readBindCode({}) } catch (caught) { malformed = caught }
  assert.equal(chatWriteUnknown(malformed), true, 'a success without the code: it may exist')
})

test('「核对」 a rename compares the name as the Host stores it', () => {
  const rename = name => ({ kind: 'rename', principal: ann, name })
  assert.deepEqual(flags(members(rename(' New '), [person('cp_ann', [qq], 'New')], soon)), APPLIED)
  assert.deepEqual(flags(members(rename('n'.repeat(80)), [person('cp_ann', [qq], 'n'.repeat(64))], soon)), APPLIED)
  assert.deepEqual(flags(members(rename(''), [person('cp_ann', [qq])], soon)), APPLIED)
  assert.deepEqual(flags(members(rename('New'), [ann], soon)), WAIT)
  assert.match(members(rename('New'), [ann], soon).text, /25 秒后再核对/)
  assert.deepEqual(flags(members(rename('New'), [ann], later)), NOT)
  assert.deepEqual(flags(members(rename('New'), [], soon)), NOT)
})

test('「核对」 a split looks at who holds the identity', () => {
  const split = { kind: 'split', principal: ann, identity: tg }
  assert.deepEqual(flags(members(split, [person('cp_ann', [qq]), person('cp_new', [tg])], soon)), APPLIED)
  assert.deepEqual(flags(members(split, [ann], soon)), WAIT)
  assert.deepEqual(flags(members(split, [ann], later)), NOT)
})

test('「核对」 a merge is applied only once the merged person is gone', () => {
  const merge = { kind: 'merge', principal: ann, from: bob }
  assert.deepEqual(flags(members(merge, [person('cp_ann', [qq, tg, other])], soon)), APPLIED)
  assert.deepEqual(flags(members(merge, [ann, bob], soon)), WAIT)
  assert.deepEqual(flags(members(merge, [person('cp_ann', [qq, tg, other]), person('cp_bob', [])], soon)), WAIT, 'still moving')
  assert.deepEqual(flags(members(merge, [ann, bob], later)), NOT)
  const elsewhere = members(merge, [ann], later)
  assert.deepEqual(flags(elsewhere), NOT)
  assert.doesNotMatch(elsewhere.text, /可以重新/)
})

test('a reply that cannot decide keeps the write locked', () => {
  const merge = { kind: 'merge', principal: ann, from: bob, since }
  assert.throws(() => memberWriteCheck(everywhere, [failed], merge, 'zh-CN', later))
  assert.throws(() => memberWriteCheck(everywhere, [ok({})], merge, 'zh-CN', later), 'a 200 without the list')
  const scoped = principalsListPlan(['qq', 'tg'])
  assert.throws(() => memberWriteCheck(scoped, [failed, ok({ principals: [person('cp_ann', [tg])] })], merge, 'zh-CN', later),
    'Bob is on qq, which did not answer')
  const block = { kind: 'unblock', block: { key: 'qq', ...qq }, label: 'A', since }
  const requests = blocksListRequests(['qq', 'tg'])
  assert.throws(() => blockWriteCheck(requests, [failed, ok({ blocks: [] })], ['qq', 'tg'], block, 'zh-CN', later))
  assert.throws(() => blockWriteCheck(blocksListRequests(), [ok({})], [], block, 'zh-CN', later))
  assert.throws(() => ownerWriteCheck(null, { name: 'Ann', since }))
})

test('「核对」 a block, an unblock and the global owner', () => {
  const row = { level: 'global', key: '', ...qq }
  const check = (kind, blocks, now) => flags(blockWriteCheck(blocksListRequests(), [ok({ blocks })], [], { kind, block: { key: '', ...qq }, label: 'A', since }, 'zh-CN', now))
  assert.deepEqual([check('block', [row], soon), check('block', [], soon), check('block', [], later)], [APPLIED, WAIT, NOT])
  assert.deepEqual([check('unblock', [], soon), check('unblock', [row], soon), check('unblock', [row], later)], [APPLIED, WAIT, NOT])
  assert.deepEqual(check('block', [{ ...row, level: 'adapter', key: 'qq' }], later), NOT, 'a block elsewhere is another one')
  const owner = level => ({ principal: { ...person('cp_ann', [qq], 'Ann'), roles: [{ level, key: level === 'global' ? '' : 'qq', role: 'owner' }] } })
  assert.deepEqual(flags(ownerWriteCheck(owner('global'), { name: 'Ann', since }, 'zh-CN', soon)), APPLIED)
  assert.deepEqual(flags(ownerWriteCheck(owner('adapter'), { name: 'Ann', since }, 'zh-CN', soon)), WAIT)
  assert.deepEqual(flags(ownerWriteCheck({}, { name: 'Ann', since }, 'zh-CN', later)), NOT)
})

test('every result reads in English', () => {
  for (const plan of [{ kind: 'rename', principal: ann, name: 'New' }, { kind: 'rename', principal: ann, name: '' }, { kind: 'split', principal: ann, identity: tg }, { kind: 'merge', principal: ann, from: bob }]) {
    for (const list of [[], [ann, bob], [person('cp_ann', [qq, other], 'New')], [person('cp_ann', [qq]), person('cp_x', [tg])]]) {
      for (const now of [soon, later]) assert.doesNotMatch(members(plan, list, now, 'en').text, CJK)
    }
  }
  for (const kind of ['block', 'unblock']) for (const blocks of [[], [{ level: 'global', key: '', ...qq }]]) {
    assert.doesNotMatch(blockWriteCheck(blocksListRequests(), [ok({ blocks })], [], { kind, block: { key: '', ...qq }, label: 'A', since }, 'en', later).text, CJK)
  }
  assert.doesNotMatch(ownerWriteCheck({}, { name: 'Ann', since }, 'en', later).text, CJK)
})

/** Runs the hook with a persistent fake state; `render()` returns what the page would get. */
function holdHook(check) {
  const file = new URL('../console-ui/src/scope/use-chat-write-hold.tsx', import.meta.url)
  const local = createRequire(file)
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const cells = [], toasts = [], settled = []
  let cursor = 0, held = null
  const cell = initial => { const index = cursor++; if (!(index in cells)) cells[index] = initial; return [cells[index], value => { cells[index] = value }] }
  const mocks = {
    react: { useState: cell, useRef: value => ({ current: value }), useEffect() {} },
    '../i18n': { useI18n: () => ({ locale: 'zh-CN', t: (key, values) => translate('zh-CN', key, values) }) },
    '../components/StatusState': { StatusState: 'status-state' },
    '../components/toast': { useToast: () => ({ info: text => toasts.push(text) }) },
    '../pages/access/use-held-write': { useHeldWrite: () => [held, value => { held = typeof value === 'function' ? value(held) : value }] },
  }
  const module = { exports: {} }
  new Function('require', 'exports', 'module', code)(name => mocks[name] ?? local(name), module.exports, module)
  const render = () => { cursor = 0; return module.exports.useChatWriteHold('p', { check, onSettled: () => settled.push(true) }) }
  const press = async () => { render().notice.props.children.props.onVerify(); await new Promise(resolve => setImmediate(resolve)) }
  return { render, press, toasts, settled }
}

test('a held write stays locked until a check settles it, and only the read runs', async () => {
  const replies = [() => { throw new Error('down') }, () => ({ applied: false, settled: false, text: '等' }), () => ({ applied: true, settled: true, text: '生效' })]
  const asked = []
  const hook = holdHook(async plan => { asked.push(plan); return replies.shift()() })
  assert.deepEqual([hook.render().held, hook.render().notice], [false, null])
  const plan = { kind: 'merge' }
  hook.render().hold(plan, new Error('timed out'))
  const state = () => hook.render().notice.props.children.props
  assert.equal(state().kind, 'unknown')
  assert.equal(state().onRetry, undefined, 'never a retry')
  assert.match(state().description, /请先核对/)
  assert.deepEqual(asked, [], 'nothing runs by itself')
  await hook.press()
  assert.match(state().description, /核对失败/)
  await hook.press()
  assert.equal(state().description, '等')
  assert.deepEqual([hook.render().held, hook.settled.length], [true, 0])
  await hook.press()
  assert.deepEqual([hook.render().held, hook.toasts, hook.settled.length], [false, ['生效'], 1])
  assert.ok(asked.length === 3 && asked.every(item => item === plan))
})

test('each write goes to the unknown path before it is shown as a failure, and its buttons lock', () => {
  const page = source('pages/chat-members/index.tsx'), blocks = source('pages/chat-members/ChatBlocks.tsx'), me = source('scope/ChatIdentityPanels.tsx')
  for (const [text, writes] of [[page, 1], [blocks, 2], [me, 2]]) {
    assert.equal(text.match(/\} catch \(failure\) \{\s*(?:\/\/[^\n]*\n\s*)?if \(chatWriteUnknown\(failure\)\)/gu)?.length, writes)
  }
  assert.equal(page.match(/disabled=\{editLocked\}/gu)?.length, 3, '改名, 归并, 拆分')
  assert.match(page, /disabled=\{blockLocked\} onClick=\{onBlock\}/u)
  assert.match(blocks, /disabled=\{held \|\| busy !== null\}/u)
  assert.match(blocks, /disabled=\{held \|\| state\.status !== 'ready'\}/u)
  assert.match(me, /disabled=\{busy \|\| ownerWrite\.held \|\| !speaks\}/u)
  // The dialog closes and the list is read again.
  assert.match(page, /onUnknown=\{\(plan, error\) => \{ setEditing\(null\); memberWrite\.hold\(plan, error\); load\(\) \}\}/u)
  assert.match(page, /setBlocking\(null\); blockWrite\.hold\(plan, error\); refreshBlocks\(\)/u)
  assert.match(me, /setConfirmOwner\(false\)\s*ownerWrite\.hold\([^\n]*\n\s*refresh\(\)/u)
})
