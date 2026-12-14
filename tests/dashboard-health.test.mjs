import { prepareLocaleModule } from './locale-fixture.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
const source = readFileSync(new URL('../console-ui/src/pages/dashboard-health.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText
const { summarizeOptional } = await import(`data:text/javascript;base64,${Buffer.from(prepareLocaleModule(compiled)).toString('base64')}`)

test('unreadable log statistics remain unknown while readable empty levels mean zero', () => {
  assert.equal(summarizeOptional(null, null).errorLogs, null)
  assert.equal(summarizeOptional({ byLevel: {} }, null).errorLogs, 0)
  assert.equal(summarizeOptional({ byLevel: { error: 2 } }, null).errorLogs, 2)
  // zhin#64 error-count-windows-differ: the 24-hour count, when the Host sends it, is kept apart.
  assert.equal(summarizeOptional({ byLevel: { error: 2 } }, null).recentErrorLogs, null)
  assert.equal(summarizeOptional({ byLevel: { error: 2 }, recentErrors: { count: 0, windowHours: 24 } }, null).recentErrorLogs, 0)
  assert.match(readFileSync(new URL('../console-ui/src/pages/dashboard.tsx', import.meta.url), 'utf8'), /\(optional\.recentErrorLogs \?\? optional\.errorLogs\) === 0/)
})
test('missing Agent runtime is distinct from an installed runtime with no bindings', () => {
  assert.equal(summarizeOptional(null, { total: 0, note: 'Agent runtime 未装配（basic/cli 未接线 acquireAgentRuntime）' }).agentStatus, 'unavailable')
  assert.equal(summarizeOptional(null, { total: 0 }).agentStatus, 'available')
  assert.equal(summarizeOptional(null, null).agentStatus, 'unknown')
})

test('dashboard requires known zero errors and labels root-excluding statistics honestly', () => {
  const dashboard = readFileSync(new URL('../console-ui/src/pages/dashboard.tsx', import.meta.url), 'utf8')
  assert.match(dashboard, /\(optional\.recentErrorLogs \?\? optional\.errorLogs\) === 0/)
  assert.match(dashboard, /\.\.\.optionalSummary/)
  assert.match(dashboard, /i18n\.t\("\{0\} 个正在运行", \[stats\.plugins\.active\]\)/)
  const plugins = readFileSync(new URL('../console-ui/src/pages/plugins.tsx', import.meta.url), 'utf8')
  assert.match(plugins, /title=\{i18n\.t\("插件"\)\}/)
  assert.match(plugins, /i18n\.t\("共 \{0\} 个", \[rows\.length\]\)/)
})

test('optional empty Agent does not become an operational incident and unreadable logs never look stable', () => {
 const dashboard = readFileSync(new URL('../console-ui/src/pages/dashboard.tsx', import.meta.url), 'utf8')
 assert.doesNotMatch(dashboard, /title: '尚未配置 Agent'/)
 const logs = readFileSync(new URL('../console-ui/src/pages/logs/LogWorkbench.tsx', import.meta.url), 'utf8')
 assert.match(logs, /state\.stats \? levelCount\(level\) : '—'/)
 assert.match(logs, /state\.error \?/)
 const page = readFileSync(new URL('../console-ui/src/pages/logs/LogViewer.tsx', import.meta.url), 'utf8')
 assert.match(page, /setStats\(null\)/)
})
