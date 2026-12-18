import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { inferenceError, inferenceReadError, inferenceRequest, InferenceRequestError } from '../console-ui/src/pages/inference/model.mjs'

// 「AI 与模型」 read failures (Host 500 without a code, a reply that is not JSON, no reply at all) all became
// code 'unavailable' and fell through to the write fallback 「操作未完成，请稍后重新读取。」: no reason, no 重试.
const VAGUE = '操作未完成，请稍后重新读取。'
async function rejection(fetch) {
  try { await inferenceRequest(fetch, {}) } catch (error) { return error }
  assert.fail('expected a rejection')
}
const json = (status, body) => async () => ({ ok: status < 400, status, json: async () => body })
const html = status => async () => ({ ok: status < 400, status, json: async () => { throw new SyntaxError('Unexpected token <') } })
const offline = async () => { throw new TypeError('Failed to fetch') }

test('a Host 500 without a code says HTTP 500 and the Host log', async () => {
  const error = await rejection(json(500, { success: false, error: 'boom' }))
  assert.equal(error.code, 'unavailable')
  const read = inferenceReadError(error)
  assert.match(read.text, /HTTP 500/)
  assert.match(read.text, /Host 日志/)
  assert.equal(read.detail, 'HTTP 500')
  assert.notEqual(read.text, VAGUE)
})

test('a reply that is not JSON names the status and the proxy', async () => {
  const error = await rejection(html(502))
  assert.equal(error.transport, 'invalid-response')
  const read = inferenceReadError(error)
  assert.match(read.text, /HTTP 502/)
  assert.match(read.text, /反向代理/)
  assert.match(read.detail, /HTTP 502 · 回复不是 JSON/)
})

test('no reply at all says so instead of inventing a status', async () => {
  const error = await rejection(offline)
  assert.equal(error.transport, 'network')
  const read = inferenceReadError(error)
  assert.match(read.text, /没有收到 Host 的回复/)
  assert.doesNotMatch(read.text, /HTTP/)
})

test('failures the Host named keep their own text; writes keep the old fallback', async () => {
  assert.equal(inferenceReadError(new InferenceRequestError('forbidden', 403)), null)
  assert.equal(inferenceReadError(new InferenceRequestError('not-installed', 404)), null)
  assert.equal(inferenceError(new InferenceRequestError('unavailable', 500)), VAGUE)
})

test('English read errors are fully translated', async () => {
  for (const error of [await rejection(json(500, {})), await rejection(html(502)), await rejection(offline), new Error('x')]) {
    const read = inferenceReadError(error, 'en')
    assert.doesNotMatch(read.text + read.detail, /[一-鿿]/u)
  }
})

test('the hook keeps read errors apart and the workspace shows 读取失败 with 重试', async () => {
  const hook = await readFile(new URL('../console-ui/src/pages/inference/useInferenceManagement.ts', import.meta.url), 'utf8')
  assert.match(hook, /const read = inferenceReadError\(failure, copy\.current\.locale\)\n\s+if \(read\) setReadError\(read\)\n\s+else setError\(inferenceError\(failure/)
  const workspace = await readFile(new URL('../console-ui/src/pages/inference/Workspace.tsx', import.meta.url), 'utf8')
  assert.match(workspace, /m\.readError \? \(\s*<StatusState kind="error"[^>]*description=\{m\.readError\.text\} error=\{m\.readError\.detail\} onRetry=\{\(\) => void m\.load\(\)\}/)
})

test('a Host-sent unavailable with diagnostics keeps its details text', async () => {
  const error = await rejection(json(503, { success: false, code: 'unavailable', details: { step: 'identity' } }))
  assert.equal(inferenceReadError(error), null)
})

test('every user of the hook shows the read error, so no page waits forever or blames the login', async () => {
  const one = await readFile(new URL('../console-ui/src/pages/inference/OneScreenConfig.tsx', import.meta.url), 'utf8')
  assert.match(one, /if \(m\.readError\) \{\n\s+return <StatusState kind="error"[^>]*onRetry=\{\(\) => void m\.load\(\)\}/)
  assert.equal(one.match(/m\.readError \? \(/g)?.length, 1, 'also below the loaded view')
  const personal = await readFile(new URL('../console-ui/src/pages/PersonalSessionPanel.tsx', import.meta.url), 'utf8')
  assert.match(personal, /m\.readError \? <ErrorAlert error=\{m\.readError\.text\} \/>/)
  assert.match(personal, /!m\.error && !m\.readError && !owner && !m\.busy/)
})

test('a code the Console has no text for (gateway instance_unavailable, storage-unavailable) is a read error with the code', async () => {
  for (const [status, code] of [[503, 'instance_unavailable'], [504, 'instance_timeout'], [503, 'storage-unavailable']]) {
    const read = inferenceReadError(await rejection(json(status, { success: false, code })))
    assert.match(read.text, new RegExp(`HTTP ${status}`))
    assert.equal(read.detail, `HTTP ${status} · ${code}`)
  }
  assert.equal(inferenceReadError(new InferenceRequestError('storage-integrity', 503)), null)
})

test('a refusal reason keeps its authored text even without a code', async () => {
  const error = await rejection(json(400, { success: false, reason: 'environment-name' }))
  assert.equal(inferenceReadError(error), null)
  assert.match(inferenceError(error), /_API_KEY/)
})
