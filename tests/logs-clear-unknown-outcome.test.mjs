import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { logWriteFailure } from '../console-ui/src/pages/logs/read-state.mjs'

// #64 `logs-clear-unknown-outcome`: 「清空全部日志」 / 「清理」 said 「清空失败」/「清理失败」 for any
// non-OK reply, also when the outcome was unknown (504 instance_timeout, requestOutcome 'unknown'),
// while the global banner said the result was unknown; the Host's reason was dropped.
const CJK = /[一-鿿]/u
const timeout = { status: 504, body: { success: false, code: 'instance_timeout', error: 'The instance did not answer in time', requestOutcome: 'unknown' } }

test('an unknown outcome is not 「失败」: it says the logs may already be gone and were re-read', () => {
  for (const reply of [timeout, { networkError: true }, { status: 504, body: null }, { status: 502, body: null }, { status: 408, body: null }, { status: 524, body: null }, { status: 200, body: null }]) {
    const clear = logWriteFailure(reply, 'clear')
    assert.equal(clear.unknown, true, JSON.stringify(reply))
    assert.match(clear.text, /日志可能已经清空/)
    assert.match(clear.text, /已重新读取日志/)
    assert.doesNotMatch(clear.text, /失败/)
    assert.match(clear.text, /^结果未知/, 'matches the banner wording')
    assert.match(logWriteFailure(reply, 'cleanup').text, /日志可能已经清理/)
    assert.doesNotMatch(logWriteFailure(reply, 'clear', 'en').text, CJK)
    assert.doesNotMatch(logWriteFailure(reply, 'cleanup', 'en').text, CJK)
  }
})

test('other failures say why and keep the Host reason', () => {
  const refused = logWriteFailure({ status: 403, body: { success: false, code: 'forbidden', error: 'Forbidden' } }, 'clear')
  assert.deepEqual([refused.unknown, refused.text, refused.detail], [false, '当前身份没有清空日志的权限。', 'Forbidden'])
  assert.equal(logWriteFailure({ status: 403, body: { success: false, code: 'forbidden' } }, 'cleanup').text, '当前身份没有清理日志的权限。')
  // An expired session is not 「没有权限」.
  assert.equal(logWriteFailure({ status: 401, body: { success: false, code: 'unauthorized' } }, 'clear').text, '登录已失效，请重新登录。')
  // A 502 whose body says it was not sent stays 「请求没有发出」.
  assert.equal(logWriteFailure({ status: 502, body: { success: false, error: 'down', requestOutcome: 'not-dispatched' } }, 'clear').unknown, false)
  const notSent = logWriteFailure({ status: 503, body: { success: false, code: 'instance_unavailable', error: 'down', requestOutcome: 'not-dispatched' } }, 'cleanup')
  assert.equal(notSent.unknown, false)
  assert.match(notSent.text, /请求没有发出/)
  const plain = logWriteFailure({ status: 500, body: { success: false, error: 'SQLITE_READONLY' } }, 'cleanup')
  assert.deepEqual([plain.unknown, plain.text, plain.detail], [false, '日志没有清理，请查看原因后重试。', 'SQLITE_READONLY'])
  // A 200 that says success: false is a refusal with its reason, not an unknown outcome.
  const declined = logWriteFailure({ status: 200, body: { success: false, error: 'busy' } }, 'clear')
  assert.deepEqual([declined.unknown, declined.detail], [false, 'busy'])
  // Declined without a reason: no 「HTTP 200」 under 「没有清空」.
  assert.equal(logWriteFailure({ status: 200, body: { success: false } }, 'clear').detail, null)
  assert.equal(logWriteFailure({ status: 500, body: null }, 'clear').detail, 'HTTP 500')
  assert.doesNotMatch(logWriteFailure({ status: 500, body: { error: 'x' } }, 'clear', 'en').text, CJK)
})

test('the log viewer (page and bottom panel) re-reads on an unknown outcome instead of reporting 「失败」', () => {
  const source = readFileSync(new URL('../console-ui/src/pages/logs/LogViewer.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /"清空失败"|"清理失败"/)
  assert.match(source, /if \(failure\.unknown\) \{\s*invalidateLogReads\(\)\s*void fetchLogs\(\)\s*void fetchStats\(\)\s*warning\(failure\.text\)/)
  assert.match(source, /reportLogWriteFailure\(result\.failure, 'clear'\)/)
  assert.match(source, /reportLogWriteFailure\(result\.failure, 'cleanup'\)/)
  assert.match(source, /catch \{ return \{ failure: \{ networkError: true \} \} \}/)
})
