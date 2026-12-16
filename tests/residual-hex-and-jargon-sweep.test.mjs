import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = new URL('..', import.meta.url).pathname
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8')

const LEGACY_HEX_RE = /#(e2ebf0|0891b2|ecfeff|111922|16212c|f6f9fb|0e7490|22d3ee|f4f9fb|edf3f6|06b6d4|141e29)\b/i

test('residual sweep targets have zero legacy cyan/cool-blue hardcoded hex colors', () => {
  const files = [
    'console-ui/src/components/UnderlineTabs.tsx',
    'console-ui/src/components/EmptyState.tsx',
    'console-ui/src/components/SystemRingGauges.tsx',
    'console-ui/src/components/FirstRunChecklist.tsx',
    'console-ui/src/pages/schedules.css',
    'console-ui/src/pages/schedules.tsx',
    'console-ui/src/pages/files/files-page.tsx',
    'console-ui/src/pages/introspection/index.tsx',
    'console-ui/src/settings.css',
  ]

  for (const file of files) {
    const content = read(file)
    assert.doesNotMatch(
      content,
      LEGACY_HEX_RE,
      `${file} should use ADR 0063 --console-* tokens instead of legacy hardcoded hex colors`,
    )
  }
})

test('normal-mode internal jargon leaks are gated or rewritten to plain copy', () => {
  const summary = read('console-ui/src/pages/PluginManagementSummary.tsx')
  assert.match(summary, /\{developerMode \? \(\s*<Disclosure[\s\S]*summary=\{i18n\.t\('开发者诊断'\)\}/)

  const detail = read('console-ui/src/pages/plugin-detail.tsx')
  assert.match(detail, /\{developerMode && \([\s\S]*<Disclosure[\s\S]*summary=\{i18n\.t\("开发者诊断"\)\}/)

  const cron = read('console-ui/src/pages/cron.tsx')
  assert.doesNotMatch(cron, />Prompt<\/label>/)
  assert.doesNotMatch(cron, /会将 Prompt 发送/)
  assert.match(cron, /i18n\.t\("执行说明"\)/)

  const workbench = read('console-ui/src/pages/logs/LogWorkbench.tsx')
  assert.doesNotMatch(workbench, /事件 Inspector/)
  assert.match(workbench, /aria-label=\{i18n\.t\("日志详情"\)\}/)

  const welcome = read('console-ui/src/pages/WelcomeFlowContext.tsx')
  assert.doesNotMatch(welcome, /应用不等于平台业务验证/)

  const sessions = read('console-ui/src/pages/agent-sessions.tsx')
  assert.match(sessions, /useDeveloperMode\(\)/)
  assert.match(sessions, /\{developerMode \? \(\s*<details[\s\S]*i18n\.t\('技术详情'\)/)

  const taskCenter = read('console-ui/src/pages/task-center.tsx')
  assert.doesNotMatch(taskCenter, /运行代或任务修订|旧运行代/)

  const taskModel = read('console-ui/src/pages/task-center-model.mjs')
  assert.doesNotMatch(taskModel, /缺少当前代/)
})
