import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  buildScheduleDryRunRequest,
  explainScheduleDryRunError,
  readScheduleDryRunResult,
} from '../console-ui/src/pages/schedule-dry-run-model.mjs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('buildScheduleDryRunRequest sets dryRun: true on schedule:run', () => {
  assert.deepEqual(buildScheduleDryRunRequest('job-morning'), {
    type: 'schedule:run',
    id: 'job-morning',
    dryRun: true,
  })
})

test('readScheduleDryRunResult parses responseText, resolvedTools, and unattendedApproval', () => {
  const parsed = readScheduleDryRunResult({
    dryRun: true,
    responseText: '早安！今天上海晴 22°C。',
    resolvedTools: ['weather', 'news_search'],
    unattendedApproval: { status: 'approved', reason: '只读工具自动通过' },
    durationMs: 1420,
  }, 'zh-CN')
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.result, {
    text: '早安！今天上海晴 22°C。',
    tools: ['weather', 'news_search'],
    unattendedApproval: ['自动审批通过', '只读工具自动通过'],
    skipped: false,
    durationMs: 1420,
  })

  const en = readScheduleDryRunResult({
    dryRun: true,
    text: 'Morning briefing',
    tools: ['weather'],
    unattendedApproval: { approved: false, notes: ['Needs manual review'] },
  }, 'en')
  assert.equal(en.ok, true)
  assert.deepEqual(en.result, {
    text: 'Morning briefing',
    tools: ['weather'],
    unattendedApproval: ['Auto-denied', 'Needs manual review'],
    skipped: false,
  })
})

test('readScheduleDryRunResult supports zhin#1785 response shape with toolCalls, previewOnly, status, and deliveryPreview', () => {
  const parsed = readScheduleDryRunResult({
    ok: true,
    dryRun: true,
    previewOnly: true,
    text: '今日早报：一切平稳。',
    status: 'completed',
    toolCalls: ['weather', 'calendar_today'],
    unattendedApproval: { status: 'approved', reason: '只读工具无需人工确认' },
    deliveryPreview: { channel: 'im', target: { platform: 'icqq', sceneId: 'group:123456' }, wouldSend: false },
  }, 'zh-CN')
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.result, {
    text: '今日早报：一切平稳。',
    tools: ['weather', 'calendar_today'],
    unattendedApproval: ['自动审批通过', '只读工具无需人工确认'],
    skipped: false,
  })
})

test('readScheduleDryRunResult flags older Host responses without dryRun preview fields as unsupported', () => {
  const legacy = readScheduleDryRunResult({ success: true, id: 'job-1', runId: 'run-1' }, 'zh-CN')
  assert.equal(legacy.ok, false)
  assert.equal(legacy.unsupported, true)
  assert.match(legacy.error, /暂不支持定时任务试运行预览/)

  const legacyEn = readScheduleDryRunResult({ success: true, id: 'job-1' }, 'en')
  assert.equal(legacyEn.ok, false)
  assert.equal(legacyEn.unsupported, true)
  assert.match(legacyEn.error, /does not support schedule dry-run preview/)
})

test('explainScheduleDryRunError produces a clear message for unsupported Hosts and generic errors', () => {
  assert.match(
    explainScheduleDryRunError(Object.assign(new Error('unsupported option dryRun'), { code: 'unsupported' }), 'zh-CN'),
    /暂不支持定时任务试运行预览/,
  )
  assert.match(
    explainScheduleDryRunError(new Error('Unknown RPC option dryRun'), 'en'),
    /does not support schedule dry-run preview/,
  )
  assert.equal(explainScheduleDryRunError(new Error('任务不存在: job-1'), 'zh-CN'), '任务不存在: job-1')
})

test('schedules.tsx renders Dry run button and preview dialog with safety badge', () => {
  const source = read('console-ui/src/pages/schedules.tsx')
  assert.match(source, /buildScheduleDryRunRequest\(job\.id\)/)
  assert.match(source, /title=\{i18n\.t\("试运行"\)\}/)
  assert.match(source, /仅预览，未发送到目标群/)
  assert.match(source, /解析到的工具/)
  assert.match(source, /无人值守审批说明/)
})
