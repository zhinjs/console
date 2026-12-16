import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { filterLogsByLevel, matchesLogLevel } from '../console-ui/src/pages/logs/history-model.mjs'

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

test('dashboard quick-entry pills and Node.js ring card title avoid truncation at 1440px', () => {
  const dashboard = read('console-ui/src/pages/dashboard.tsx')
  assert.match(dashboard, /aria-label=\{i18n\.t\('快捷入口'\)\}\s+className="flex flex-wrap gap-2\.5"/)
  assert.match(dashboard, /className="whitespace-nowrap text-xs font-medium text-foreground"/)

  const gauges = read('console-ui/src/components/SystemRingGauges.tsx')
  assert.match(gauges, /<span className="shrink-0 whitespace-nowrap text-xs font-semibold text-foreground">\{title\}<\/span>/)
})

test('dashboard and plugins warning banners enforce symmetric horizontal padding via console tokens', () => {
  const dashboardCss = read('console-ui/src/pages/dashboard.css')
  assert.match(dashboardCss, /\.console-overview-page \.console-banner\s*\{\s*padding:\s*var\(--console-space-2\)\s+var\(--console-chip-padding-inline\);/)

  const pluginsCss = read('console-ui/src/pages/plugins.css')
  assert.match(pluginsCss, /\.console-plugins-page \.console-banner\s*\{\s*padding:\s*var\(--console-space-2\)\s+var\(--console-chip-padding-inline\);/)
})

test('config page only renders page-level ConfigurationLiveStatus when no writable PluginSettingsSection is active', () => {
  const config = read('console-ui/src/pages/config.tsx')
  assert.match(config, /\{!isEnvSection && \(showEmptyAgentsPreset \|\| !activeEntry\?\.writable\) \? \(\s*<ConfigurationLiveStatus/)
})

test('logs workbench removes redundant level dropdown, removes inner scroll trap, and syncs level filtering', () => {
  const workbench = read('console-ui/src/pages/logs/LogWorkbench.tsx')
  assert.doesNotMatch(workbench, /aria-label=\{i18n\.t\("日志级别"\)\}/)
  assert.doesNotMatch(workbench, /#0891B2|#ECFEFF/)

  const css = read('console-ui/src/pages/logs/disclosure.css')
  assert.match(css, /\.console-log-workbench \.console-log-stream-body\s*\{\s*max-height:\s*none;\s*overflow-y:\s*visible;\s*\}/)

  const viewer = read('console-ui/src/pages/logs/LogViewer.tsx')
  assert.match(viewer, /filterLogsByLevel\(scopedLogs,\s*levelFilter\)/)

  const rows = [
    { id: 1, level: 'info', message: 'started', source: 'core', timestamp: '2026-12-16T00:00:00Z' },
    { id: 2, level: 'warn', message: 'slow', source: 'core', timestamp: '2026-12-16T00:00:01Z' },
    { id: 3, level: 'WARNING', message: 'deprecated', source: 'core', timestamp: '2026-12-16T00:00:02Z' },
    { id: 4, level: 'error', message: 'boom', source: 'core', timestamp: '2026-12-16T00:00:03Z' },
    { id: 5, level: 'debug', message: 'trace', source: 'core', timestamp: '2026-12-16T00:00:04Z' },
  ]
  assert.deepEqual(filterLogsByLevel(rows, 'warn').map(r => r.id), [2, 3])
  assert.deepEqual(filterLogsByLevel(rows, 'error').map(r => r.id), [4])
  assert.deepEqual(filterLogsByLevel(rows, 'info').map(r => r.id), [1])
  assert.deepEqual(filterLogsByLevel(rows, 'debug').map(r => r.id), [5])
  assert.equal(filterLogsByLevel(rows, 'all').length, 5)
  assert.equal(matchesLogLevel('info', 'warn'), false)
  assert.equal(matchesLogLevel('fatal', 'error'), true)
})
