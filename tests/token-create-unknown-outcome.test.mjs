import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { authFailureAsError, tokenCreateCheck, tokenCreateMissingSecret, tokenCreateUnknown, tokenListOf, TOKEN_CREATE_SETTLE_MS } from '../console-ui/src/pages/access/token-create-outcome.mjs'
import { readAuthResponse, unreachableResult } from '../console-ui/src/utils/console-auth-model.mjs'
import { readIamReply } from '../console-ui/src/pages/access/iam-request.mjs'

// #64 `token-create-unknown-outcome`: issuing an API token that ran into an unknown outcome
// (504 instance_timeout, requestOutcome 'unknown') showed 「实例不可用……建议 5 秒后重试」 and left
// 「签发」 clickable; a second click issued a second token, while the first one's secret (shown only
// once) was lost. The dialogs must lock 「签发」/「创建」 and offer only 「核对」.
const CJK = /[一-鿿]/u
const read = path => readFileSync(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')
const timeout = () => Object.assign(new Error('The instance did not answer in time'), { code: 'instance_timeout', status: 504, requestOutcome: 'unknown' })

test('an IAM token creation without a trustworthy answer may have issued the token', () => {
  assert.equal(tokenCreateUnknown(timeout()), true)
  assert.equal(tokenCreateUnknown({ message: 'timeout', details: { serverCode: 'instance_timeout', httpStatus: 504, requestOutcome: 'unknown' } }), true)
  assert.equal(tokenCreateUnknown({ message: 'Failed to fetch', details: { transport: 'network' } }), true)
  // The request never reached the instance, or the Host refused it: issuing again is safe.
  assert.equal(tokenCreateUnknown({ message: 'down', details: { serverCode: 'instance_unavailable', httpStatus: 503, requestOutcome: 'not-dispatched' } }), false)
  assert.equal(tokenCreateUnknown(Object.assign(new Error('Forbidden'), { code: 'forbidden', status: 403 })), false)
  assert.equal(tokenCreateUnknown({ message: 'bad name', details: { serverCode: 'invalid_input', httpStatus: 400 } }), false)
})

test('an iam.tokens.create reply keeps the Host requestOutcome', () => {
  const t = text => text
  const replied = body => { try { readIamReply(body.status, body.json, t) } catch (error) { return error } }
  assert.equal(tokenCreateUnknown(replied({ status: 504, json: { success: false, code: 'instance_timeout', error: 'timeout', requestOutcome: 'unknown' } })), true)
  // instance_unavailable usually means not sent; the Host saying `unknown` overrides that.
  assert.equal(tokenCreateUnknown(replied({ status: 503, json: { success: false, code: 'instance_unavailable', error: 'down', requestOutcome: 'unknown' } })), true)
  assert.equal(tokenCreateUnknown(replied({ status: 503, json: { success: false, code: 'instance_unavailable', error: 'down', requestOutcome: 'not-dispatched' } })), false)
  assert.equal(tokenCreateUnknown(new TypeError('Failed to fetch')), true)
  // A bare 502 / 504 from a proxy (no Host body) may have reached the instance too.
  assert.equal(tokenCreateUnknown(replied({ status: 504, json: null })), true)
  assert.equal(tokenCreateUnknown(authFailureAsError(readAuthResponse({ status: 502, body: '<html>Bad Gateway</html>' }))), true)
  assert.equal(tokenCreateUnknown(replied({ status: 500, json: null })), false)
  // A 2xx whose body was lost or unreadable carries no token: it may have been issued.
  assert.equal(replied({ status: 200, json: null }), undefined, 'the reader reports success')
  assert.equal(tokenCreateUnknown(tokenCreateMissingSecret('no token')), true)
})

test('a failed /auth/tokens call keeps the Host code and requestOutcome for that decision', () => {
  const answer = readAuthResponse({ status: 504, body: { success: false, code: 'instance_timeout', error: 'The instance did not answer in time', requestOutcome: 'unknown' } })
  assert.equal(answer.requestOutcome, 'unknown')
  assert.equal(tokenCreateUnknown(authFailureAsError(answer)), true)
  const notSent = readAuthResponse({ status: 503, body: { success: false, code: 'instance_unavailable', error: 'down', requestOutcome: 'not-dispatched' } })
  assert.equal(tokenCreateUnknown(authFailureAsError(notSent)), false)
  // fetch rejected (also a request that timed out after being sent): the token may exist.
  assert.equal(tokenCreateUnknown(authFailureAsError(unreachableResult())), true)
  assert.equal(tokenCreateUnknown(authFailureAsError(readAuthResponse({ status: 400, body: { success: false, code: 'invalid_input', error: 'name too long' } }))), false)
  assert.equal(tokenCreateUnknown(authFailureAsError(readAuthResponse({ status: 403, body: { success: false, code: 'forbidden', error: 'no' } }))), false)
})

test('「核对」 finds a token of that name created around the attempt; an older namesake does not count', () => {
  const since = Date.UTC(2026, 11, 1, 8)
  const later = since + TOKEN_CREATE_SETTLE_MS
  const plan = { name: 'deploy', userId: 'u1', since }
  const fresh = tokenCreateCheck([{ id: 't1', name: 'deploy', userId: 'u1', createdAt: since + 1000 }], plan, 'zh-CN', since + 1000)
  assert.equal(fresh.issued, true)
  assert.deepEqual(fresh.ids, ['t1'])
  assert.match(fresh.text, /吊销/)
  assert.match(fresh.text, /只显示一次/)
  assert.doesNotMatch(tokenCreateCheck([{ id: 't1', name: 'deploy', userId: 'u1', createdAt: since }], plan, 'en').text, CJK)
  // The Host's createdAt is not compared with the browser's clock: a browser 15 minutes fast still finds it.
  assert.equal(tokenCreateCheck([{ id: 't1', name: 'deploy', userId: 'u1', createdAt: since - 15 * 60_000 }], plan, 'zh-CN', later).issued, true)
  // A namesake the page listed before the attempt is not the new token.
  const knownPlan = { ...plan, knownIds: ['old'] }
  assert.equal(tokenCreateCheck([{ id: 'old', name: 'deploy', userId: 'u1', createdAt: since - 86_400_000 }], knownPlan, 'zh-CN', later).issued, false)
  assert.equal(tokenCreateCheck([{ id: 'old', name: 'deploy', userId: 'u1' }, { id: 'new', name: 'deploy', userId: 'u1' }], knownPlan, 'zh-CN', later).issued, true)
  const none = tokenCreateCheck([
    { id: 'other', name: 'deploy', userId: 'u2', createdAt: since + 1000 },
    { id: 'x', name: 'ci', userId: 'u1', createdAt: since + 1000 },
  ], plan, 'zh-CN', later)
  assert.equal(none.issued, false)
  assert.equal(none.settled, true)
  assert.match(none.text, /可以重新签发/)
  assert.doesNotMatch(tokenCreateCheck([], plan, 'en', later).text, CJK)
  // Right after a timeout the instance may still be writing it: nothing found yet does not unlock.
  const early = tokenCreateCheck([], plan, 'zh-CN', since + 5000)
  assert.equal(early.settled, false)
  assert.match(early.text, /暂未找到[\s\S]*25 秒后再核对/)
  assert.doesNotMatch(tokenCreateCheck([], plan, 'en', since + 5000).text, CJK)
  // 个人设置 says 创建.
  assert.match(tokenCreateCheck([], { ...plan, action: 'create' }, 'zh-CN', later).text, /可以重新创建/)
  assert.match(tokenCreateCheck([{ id: 't1', name: 'deploy', userId: 'u1', createdAt: since }], { ...plan, action: 'create' }).text, /再重新创建/)
  assert.doesNotMatch(tokenCreateCheck([{ id: 't1', name: 'deploy', userId: 'u1', createdAt: since }], { ...plan, action: 'create' }, 'en').text, CJK)
  // A list reply without a token array is not an empty list.
  assert.equal(tokenListOf({}), null)
  assert.equal(tokenListOf({ tokens: 'x' }), null)
  assert.deepEqual(tokenListOf({ tokens: [] }), [])
  // Own tokens carry no user filter; an unreadable reply decides nothing.
  assert.equal(tokenCreateCheck([{ id: 't1', name: 'deploy', userId: 'me', createdAt: since }], { name: 'deploy', since }).issued, true)
  assert.throws(() => tokenCreateCheck(null, plan))
})

test('both dialogs lock 「签发」/「创建」 on an unknown outcome and offer a read-only 「核对」', () => {
  const admin = read('pages/access/tokens.tsx')
  assert.match(admin, /if \(tokenCreateUnknown\(caught\)\) onHeld\(/)
  // The hold outlives the dialog and the page, so closing and reopening either stays locked.
  assert.match(admin, /const \[issueHold, setIssueHold\] = useHeldWrite/)
  assert.match(admin, /held=\{issueHold\} onHeld=\{setIssueHold\}/)
  assert.match(admin, /disabled=\{saving \|\| !userId \|\| held !== null\}>\{saving \? i18n\.t\("处理中\.\.\."\) : i18n\.t\("签发"\)\}/)
  assert.match(admin, /kind="unknown"[^>]*onVerify=/)
  assert.match(admin, /const check = async \(\) => \{[\s\S]*?tokenCreateCheck\(tokenListOf\(await iamRead\(IAM_RPC\.TOKENS_LIST/)
  assert.match(admin, /if \(result\.issued \|\| !result\.settled\) onHeld\(current => current === held/)
  assert.match(admin, /onHeld\(current => current === held \? null : current\)/, 'a stale check never clears a newer hold')
  assert.match(admin, /throw tokenCreateMissingSecret\(/)
  assert.match(admin, /knownIds: before/)
  assert.match(admin, /const before = await iamRead\(IAM_RPC\.TOKENS_LIST, \{ userId \}/)
  assert.doesNotMatch(admin.slice(admin.indexOf('const check = async'), admin.indexOf('return (\n    <Dialog open')), /TOKENS_CREATE/, '「核对」 never issues again')
  const own = read('pages/account/index.tsx')
  assert.match(own, /if \(tokenCreateUnknown\(failure\)\) \{[^}]*setHeld\(/)
  assert.match(own, /disabled=\{busy \|\| held !== null\}/)
  assert.match(own, /if \(!next && busy\) return/)
  assert.doesNotMatch(own, /setHeld\(null\); setDays/, 'reopening keeps the hold')
  assert.match(own, /tokenListOf\(list\.data\)/)
  assert.match(own, /setHeld\(current => current === held \? null : current\)/)
  assert.match(own, /typeof result\.data\?\.token !== 'string'[\s\S]*?tokenCreateMissingSecret/)
  assert.match(own, /kind="unknown"[^>]*onVerify=/)
  assert.doesNotMatch(own.slice(own.indexOf('const check = async'), own.indexOf('const changeOpen')), /createOwnToken/, '「核对」 never creates again')
})
