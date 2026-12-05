import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { instanceLogsPlaceholder } from '../console-ui/src/pages/ops/gateway-model.mjs'

// #64 `instance-logs-error-false-empty`: 运维 → 实例「实例日志」 said 「还没有日志。实例启动后…」 under
// the read error, on a gateway without instance logs, and when 「只看错误输出」 hid every line.
const CJK = /[一-鿿]/u
const EMPTY = '还没有日志。实例启动后，标准输出与标准错误会出现在这里。'

test('a failed read with nothing read yet says nothing under the error', () => {
  assert.equal(instanceLogsPlaceholder({ total: 0, shown: 0, failed: true }), null)
})

test('a gateway without instance logs says so instead of 「还没有日志」', () => {
  assert.equal(instanceLogsPlaceholder({ total: 0, shown: 0, failed: true, unsupported: true }), '当前网关不提供实例日志。')
  assert.doesNotMatch(instanceLogsPlaceholder({ total: 0, shown: 0, failed: true, unsupported: true }, 'en'), CJK)
})

test('lines hidden by 「只看错误输出」 are 「没有错误输出」', () => {
  assert.equal(instanceLogsPlaceholder({ total: 5, shown: 0, stream: 'stderr' }), '没有错误输出。')
  // Lines read before a later failure keep their meaning.
  assert.equal(instanceLogsPlaceholder({ total: 5, shown: 0, stream: 'stderr', failed: true }), '没有错误输出。')
  assert.doesNotMatch(instanceLogsPlaceholder({ total: 5, shown: 0, stream: 'stderr' }, 'en'), CJK)
})

test('「还没有日志」 only for a read that returned no lines; shown lines need no placeholder', () => {
  assert.equal(instanceLogsPlaceholder({ total: 0, shown: 0 }), EMPTY)
  assert.equal(instanceLogsPlaceholder({ total: 0, shown: 0, stream: 'stderr' }), EMPTY)
  assert.equal(instanceLogsPlaceholder({ total: 3, shown: 3 }), null)
  assert.equal(instanceLogsPlaceholder({ total: 3, shown: 1, stream: 'stderr', failed: true }), null)
})

test('the instance page renders the placeholder from the model, not a fixed 「还没有日志」', () => {
  const source = readFileSync(new URL('../console-ui/src/pages/ops/instance.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /i18n\.t\("还没有日志/)
  assert.match(source, /instanceLogsPlaceholder\(\{[\s\S]*?failed: Boolean\(logs\.error\), unsupported: logs\.errorKind === 'unsupported'/)
  assert.match(source, /: placeholder \? <span className="text-muted-foreground">\{placeholder\}<\/span> : null\}/)
  // Nothing to say (a failed first read): no empty log box under the error either.
  assert.match(source, /: !shown\.length && !placeholder \? null : \(\s*<pre ref=\{box\}/)
})
