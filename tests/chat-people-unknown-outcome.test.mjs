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
  assert.equal(chatWriteUnknown(error({ httpStatus: 500 })), true, 'a merge that failed half way')
  assert.equal(chatWriteUnknown(error({ httpStatus: 404 })), false)
  let malformed
  try { readBindCode({}) } catch (caught) { malformed = caught }
  assert.equal(chatWriteUnknown(malformed), true, 'a success without the code: it may exist')
})

test('「核对」 a rename compares the name as the Host stores it', () => {
  const rename = name => ({ kind: 'rename', principal: ann, name })
  assert.deepEqual(flags(members(rename(' New '), [person('cp_ann', [qq], 'New')], soon)), APPLIED)
  assert.deepEqual(flags(members(rename('n'.repeat(80)), [person('cp_ann', [qq], 'n'.repeat(64))], soon)), APPLIED)
  const spaced = `${'n'.repeat(63)} more`
  assert.deepEqual(flags(members(rename(spaced), [person('cp_ann', [qq], spaced.slice(0, 64))], soon)), APPLIED, 'cut right after a space')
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
  const grant = { level: 'endpoint', key: 'tg/bot', role: 'admin' }
  const holder = { kind: 'split', principal: readPrincipal({ ...person('cp_ann', [qq, tg]), roles: [grant] }), identity: tg }
  const after = roles => [person('cp_ann', [qq]), { ...person('cp_new', [tg]), roles }]
  assert.deepEqual([flags(members(holder, after([]), soon)), flags(members(holder, after([]), later)), flags(members(holder, after([grant]), soon))], [WAIT, NOT, APPLIED])
  assert.deepEqual(flags(members(split, [ann], later)), NOT)
})

test('「核对」 a merge is applied only once the merged person is gone', () => {
  const merge = { kind: 'merge', principal: ann, from: bob }
  assert.deepEqual(flags(members(merge, [person('cp_ann', [qq, tg, other])], soon)), APPLIED)
  assert.deepEqual(flags(members(merge, [ann, bob], soon)), WAIT)
  assert.deepEqual(flags(members(merge, [ann, bob], later)), NOT)
  // The Host moves identities first and stops listing the emptied person; roles and the link follow.
  const role = (name, key = 'qq') => ({ level: key ? 'adapter' : 'global', key, role: name })
  const loaded = { ...merge, from: readPrincipal({ ...person('cp_bob', [other], 'Bob'), roles: [role('admin'), role('owner', '')] }) }
  const moved = roles => [{ ...person('cp_ann', [qq, tg, other]), roles }]
  assert.deepEqual(flags(members(loaded, moved([]), soon)), WAIT, 'roles still moving')
  const partial = members(loaded, moved([role('admin')]), later)
  assert.deepEqual(flags(partial), NOT)
  assert.match(partial.text, /没有全部移过去/)
  assert.equal(partial.incomplete, true)
  assert.deepEqual(flags(members(loaded, moved([role('owner'), role('owner', '')]), soon)), APPLIED, 'the higher role stays')
  const linked = { ...merge, from: readPrincipal({ ...person('cp_bob', [other]), consoleLink: { consoleUserId: 'u' } }) }
  assert.deepEqual(flags(members(linked, moved([]), soon)), WAIT)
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
  const narrowed = blocksListRequests(['qq'])
  assert.throws(() => blockWriteCheck(narrowed, [ok({ blocks: [] })], ['qq'], { ...block, block: { key: '', ...qq } }, 'zh-CN', later), 'a global block is not in an adapter list')
  assert.throws(() => blockWriteCheck(narrowed, [ok({ blocks: [] })], ['qq'], { ...block, block: { key: 'tg', ...tg } }, 'zh-CN', later))
  assert.throws(() => blockWriteCheck(blocksListRequests(), [ok({})], [], block, 'zh-CN', later))
  assert.throws(() => ownerWriteCheck(null, { principalId: 'cp_ann', name: 'Ann', since }))
})

test('「核对」 a block, an unblock and the global owner', () => {
  const row = { level: 'global', key: '', ...qq }
  const check = (kind, blocks, now) => flags(blockWriteCheck(blocksListRequests(), [ok({ blocks })], [], { kind, block: { key: '', ...qq }, label: 'A', since }, 'zh-CN', now))
  assert.deepEqual([check('block', [row], soon), check('block', [], soon), check('block', [], later)], [APPLIED, WAIT, NOT])
  assert.deepEqual([check('unblock', [], soon), check('unblock', [row], soon), check('unblock', [row], later)], [APPLIED, WAIT, NOT])
  assert.deepEqual(check('block', [{ ...row, level: 'adapter', key: 'qq' }], later), NOT, 'a block elsewhere is another one')
  const owner = level => ({ principal: { ...person('cp_ann', [qq], 'Ann'), roles: [{ level, key: level === 'global' ? '' : 'qq', role: 'owner' }] } })
  assert.deepEqual(flags(ownerWriteCheck(owner('global'), { principalId: 'cp_ann', name: 'Ann', since }, 'zh-CN', soon)), APPLIED)
  assert.deepEqual(flags(ownerWriteCheck(owner('adapter'), { principalId: 'cp_ann', name: 'Ann', since }, 'zh-CN', soon)), WAIT)
  const changed = ownerWriteCheck({}, { principalId: 'cp_ann', name: 'Ann', since }, 'zh-CN', later)
  assert.deepEqual(flags(changed), NOT)
  assert.match(changed.text, /无法判断/)
  assert.deepEqual(flags(ownerWriteCheck({ principal: person('cp_ann', [qq], 'Ann') }, { principalId: 'cp_ann', name: 'Ann', since }, 'zh-CN', later)), NOT)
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
  assert.doesNotMatch(ownerWriteCheck({}, { principalId: 'cp_ann', name: 'Ann', since }, 'en', later).text, CJK)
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
    './chat-write-outcome.mjs': { chatWriteUnknown },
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
  const timeout = Object.assign(new Error('x'), { details: { transport: 'timeout' } })
  let sent = 0, fail
  const sending = hook.render().send(plan, () => { sent += 1; return new Promise((_, reject) => { fail = reject }) })
  // On its way: locked (also after leaving and returning), and a second one is not sent.
  assert.deepEqual([hook.render().held, hook.render().notice], [true, null])
  assert.equal(await hook.render().send(plan, async () => { sent += 1 }), false)
  fail(timeout)
  assert.equal(await sending, false)
  assert.equal(await hook.render().send(plan, async () => { sent += 1 }), false, 'nor while unknown')
  assert.equal(sent, 1)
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
  assert.ok(asked.length === 3 && asked.every(item => item.kind === 'merge' && Number.isFinite(item.since)))
  // Refused or done: unlocked at once.
  await assert.rejects(hook.render().send(plan, async () => { throw new Error('no') }), /no/)
  assert.equal(hook.render().held, false)
  assert.equal(await hook.render().send(plan, async () => {}), true)
  assert.equal(hook.render().held, false)
})

test('every write goes through the lock, and its buttons are disabled meanwhile', () => {
  const page = source('pages/chat-members/index.tsx'), blocks = source('pages/chat-members/ChatBlocks.tsx'), me = source('scope/ChatIdentityPanels.tsx')
  assert.match(page, /await send\([\s\S]{0,260}\(\) => requestConsole<unknown>\(editing\.kind === 'rename' \? renameRequest/u)
  assert.match(blocks, /send\([^\n]*\(\) => requestConsole<unknown>\(unblockRequest\(block\)\)/u)
  assert.match(blocks, /send\([^\n]*\(\) => requestConsole<unknown>\(blockRequest\(target, level\)\)/u)
  assert.match(me, /ownerWrite\.send\([^\n]*\(\) => requestConsole<unknown>\(promoteGlobalOwnerRequest\(principal\)\)/u)
  assert.equal(page.match(/disabled=\{editLocked\}/gu)?.length, 3, '改名, 归并, 拆分')
  assert.match(page, /disabled=\{blockLocked\} onClick=\{onBlock\}/u)
  assert.match(blocks, /disabled=\{held \|\| busy !== null\}/u)
  assert.match(blocks, /disabled=\{held \|\| state\.status !== 'ready'\}/u)
  assert.match(me, /disabled=\{busy \|\| ownerWrite\.held \|\| !speaks\}/u)
})
