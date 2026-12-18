import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { scheduleAgentErrorMessage } from '../console-ui/src/pages/schedule-agent-model.mjs'
import { traceFailure, traceFailureKind } from '../console-ui/src/pages/conversation-trace-model.mjs'
import { IamRequestError, iamErrorKind } from '../console-ui/src/pages/access/iam-request.mjs'
import { permissionHttpError } from '../console-ui/src/pages/permission-explanation-model.mjs'
import { executionFailure } from '../console-ui/src/pages/schedule-executions-model.mjs'

const SRC = join(import.meta.dirname, '..', 'console-ui', 'src', 'pages')
const read = (...parts) => readFileSync(join(SRC, ...parts), 'utf8')

test('schedule_agent_heartbeat distinguishes non-Agent deterministic tasks from heartbeat tasks', () => {
  const refused = (message) => Object.assign(new Error(message), { details: { dataCode: 'schedule_agent_heartbeat' } })
  assert.equal(
    scheduleAgentErrorMessage(refused('非 Agent 任务不能指定 Agent'), 'zh-CN'),
    '非 Agent 类型的确定性任务不能指定 Agent。',
  )
  assert.equal(
    scheduleAgentErrorMessage(refused('Non-agent template task cannot set agent'), 'en'),
    'Non-Agent deterministic tasks cannot specify an Agent.',
  )
  assert.equal(
    scheduleAgentErrorMessage(refused('心跳任务不能指定 Agent'), 'zh-CN'),
    '心跳任务固定由默认 Agent 执行，不能指定 Agent。',
  )
})

test('cron.tsx hides Agent row for deterministic jobs and passes actionKind to ScheduleExecutions', () => {
  const cron = read('cron.tsx')
  assert.match(cron, /actionKind\?: string/)
  assert.match(cron, /<ScheduleExecutions[^>]*actionKind=\{job\.actionKind\}/)
  const schedules = read('schedules.tsx')
  assert.match(schedules, /actionKind=\{historyFilter\?\.actionKind\}/)
})

test('traceFailure softens 404 copy and traceFailureKind classifies 404/503/other', () => {
  assert.equal(traceFailureKind(404), '404')
  assert.equal(traceFailureKind(503), '503')
  assert.equal(traceFailureKind(500), 'other')
  assert.equal(traceFailure(404, 'zh-CN'), '该记录未保存或已过期。')
  assert.doesNotMatch(traceFailure(404, 'zh-CN'), /Host/)
  assert.equal(traceFailure(404, 'en'), 'This record was not saved or has expired.')
})

test('SessionMessageDetails separates 404 (kind=404) from 501', () => {
  const source = read('SessionMessageDetails.tsx')
  assert.match(source, /response\.status === 404/)
  assert.match(source, /kind: '404'/)
  assert.match(source, /response\.status === 501/)
  assert.match(source, /<ErrorAlert kind=\{error\.kind\}/)
})

test('iamErrorKind only maps explicit unavailable codes and copy references .zhin/gateway.db', () => {
  const generic503 = new IamRequestError('Service Unavailable', { status: 503, code: 'failed' })
  assert.equal(iamErrorKind(generic503), 'failed')
  const explicit = new IamRequestError('DB unavailable', { status: 503, code: 'unavailable' })
  assert.equal(iamErrorKind(explicit), 'unavailable')
  const accessComponents = read('access', 'access-components.tsx')
  assert.match(accessComponents, /\.zhin\/gateway\.db/)
  assert.doesNotMatch(accessComponents, /项目数据库|运维 → 数据库/)
})

test('permission, execution, diagnostic and task errors separate 401/403 and name real RBAC permissions', () => {
  assert.equal(permissionHttpError(401, 'zh-CN'), '登录已失效，请重新登录。')
  assert.match(permissionHttpError(403, 'zh-CN'), /status\.view/)
  assert.doesNotMatch(permissionHttpError(403, 'zh-CN'), /full scope|演示权限/)
  assert.match(executionFailure(403, 'zh-CN'), /ops\.schedule\.read/)
  assert.doesNotMatch(executionFailure(403, 'zh-CN'), /full 权限/)
  assert.match(read('endpoint-detail', 'MessageDiagnostics.tsx'), /status\.view/)
  assert.doesNotMatch(read('endpoint-detail', 'MessageDiagnostics.tsx'), /full scope/)
  assert.match(read('task-center.tsx'), /feature\.view/)
  assert.doesNotMatch(read('task-center.tsx'), /full scope/)
})

test('PersonalSessionPanel guards login prompt on !m.error and uses kind=404 for missing session', () => {
  const source = read('PersonalSessionPanel.tsx')
  assert.match(source, /!m\.error && !m\.readError && !owner && !m\.busy/)
  assert.match(source, /kind: '404'/)
  assert.match(source, /<ErrorAlert kind=\{error\.kind\}/)
})
