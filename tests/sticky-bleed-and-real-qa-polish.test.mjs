import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('scrollport .console-main stays flush (padding: 0) and sticky bars use strong frosted glass at z-index 20', () => {
  const designSystem = read('console-ui/src/design-system.css')
  const mainBlock = designSystem.match(/\.console-main\s*\{[^}]*\}/)?.[0] ?? ''
  assert.doesNotMatch(mainBlock, /padding\s*:/, 'design-system.css must not re-add padding to .console-main over shell.css padding: 0')

  const styleCss = read('client/style.css')
  assert.match(styleCss, /\.console-page-tabs\.is-sticky\s*\{[^}]*top:\s*0;[^}]*z-index:\s*20;[^}]*background-color:\s*var\(--zc-glass-bg-strong\);[^}]*backdrop-filter:/s)

  const logCss = read('console-ui/src/pages/logs/disclosure.css')
  assert.match(logCss, /\.console-log-sticky-head\s*\{[^}]*position:\s*sticky;[^}]*top:\s*0;[^}]*z-index:\s*20;[^}]*background-color:\s*var\(--zc-glass-bg-strong\);[^}]*backdrop-filter:/s)
  assert.doesNotMatch(logCss, /--console-surface\)\s*\/\s*0\./, 'sticky log head must use the glass strong token rather than a raw translucent surface literal')

  const objectPageCss = read('console-ui/src/scope/object-page.css')
  assert.match(objectPageCss, /\.console-object-tablist-scroll\s*\{[^}]*position:\s*sticky;[^}]*top:\s*0;[^}]*z-index:\s*20;[^}]*background-color:\s*var\(--zc-glass-bg-strong\);[^}]*backdrop-filter:/s)
  // The tablist sits 20px (section gap) under the header row; an upward shield would paint over its badges and buttons.
  const tablistBlock = objectPageCss.match(/\.console-object-tablist-scroll\s*\{[^}]*\}/)?.[0] ?? ''
  assert.doesNotMatch(tablistBlock, /box-shadow\s*:/, 'sticky tablist must not paint over the row above it')

  const pluginsCss = read('console-ui/src/pages/plugins.css')
  assert.doesNotMatch(pluginsCss, /position:\s*sticky/, 'multi-row plugin/marketplace toolbars must not stack sticky below PageTabs')
})

test('/config sticky directory tree activates at 48rem with clean top offset', () => {
  const treeCss = read('console-ui/src/pages/settings-tree.css')
  assert.match(treeCss, /@container console \(width >= 48rem\)/)
  assert.match(treeCss, /\.console-settings-tree-sidebar\.is-mobile-collapsed\s*\{[^}]*position:\s*sticky;[^}]*top:\s*var\(--console-space-4\);/s)
})

test('every 开发者诊断 disclosure in plugin-detail.tsx is gated behind developerMode', () => {
  const detail = read('console-ui/src/pages/plugin-detail.tsx')
  const matches = [...detail.matchAll(/summary=\{i18n\.t\("开发者诊断"\)\}/g)]
  assert.equal(matches.length, 2, 'expected both 开发者诊断 disclosures in plugin-detail.tsx')
  for (const match of matches) {
    const before = detail.slice(Math.max(0, (match.index ?? 0) - 220), match.index ?? 0)
    assert.match(before, /developerMode\s*(\?|&&)/, 'every 开发者诊断 disclosure must be conditionally rendered behind developerMode')
  }
})

test('/ai?tab=usage 4-KPI grid, marketplace 2-line title, and /schedules breadcrumb polish', () => {
  const report = read('console-ui/src/pages/token-usage-report.tsx')
  assert.match(report, /<StatGrid label=\{i18n\.t\("用量汇总"\)\} data-columns="4">/)
  assert.match(report, /className="block whitespace-nowrap"/)

  const styleCss = read('client/style.css')
  assert.match(styleCss, /\[data-slot="stat-grid"\]\[data-columns="4"\]\s*>\s*\.console-stat-grid\s*\{[^}]*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\);/s)

  const marketplace = read('console-ui/src/pages/marketplace.tsx')
  assert.match(marketplace, /line-clamp-2 min-w-0/)

  const dashboard = read('console-ui/src/layouts/dashboard.tsx')
  assert.match(dashboard, /navigation\.current\?\.path !== '\/schedules' && navigation\.parent\?\.path !== '\/schedules'/)
})
