import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import * as historyModel from '../console-ui/src/pages/logs/history-model.mjs'

const require = createRequire(import.meta.url)
const source = path => readFile(new URL(`../console-ui/src/${path}`, import.meta.url), 'utf8')
const nodes = node => node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).flatMap(nodes)] : []
const text = node => typeof node === 'string' ? node : node && typeof node === 'object' ? [node.props?.children].flat(Infinity).map(text).join('') : ''

function compile(code, mocks) {
  const module = { exports: {} }
  const output = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  new Function('require', 'module', 'exports', output)(
    name => Object.hasOwn(mocks, name) ? mocks[name] : name.endsWith('.css') ? {} : require(name),
    module,
    module.exports,
  )
  return module.exports
}

function renderLogWorkbench({ developerMode = false, level = 'all', logs = [] } = {}) {
  const slots = []
  let cursor = 0
  const hooks = {
    useState(initial) {
      const index = cursor++
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
      return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value }]
    },
  }
  const i18n = { locale: 'zh-CN', t: (msg, values) => translate('zh-CN', msg, values) }
  const ui = Object.fromEntries(
    ['Badge', 'Button', 'Checkbox', 'DropdownMenu', 'DropdownMenuContent', 'DropdownMenuItem', 'DropdownMenuLabel', 'DropdownMenuSeparator', 'DropdownMenuTrigger', 'EmptyState', 'ErrorAlert', 'Input', 'ListItemButton', 'SelectField', 'StatCard', 'StatGrid']
      .map(name => [name, name]),
  )
  return source('pages/logs/LogWorkbench.tsx').then(code => {
    const mod = compile(code, {
      react: hooks,
      'react-router-dom': { Link: 'a' },
      'lucide-react': new Proxy({}, { get: (_t, key) => key }),
      '../../components/StatusState': { StatusState: 'status-state' },
      '../../i18n': { useI18n: () => i18n },
      '../../hooks/useDeveloperMode': { useDeveloperMode: () => [developerMode, () => {}] },
      './history-model.mjs': historyModel,
      '@zhin.js/console-ui': { cn: (...parts) => parts.filter(Boolean).join(' '), ...ui },
    })
    const state = {
      loading: false,
      source: '',
      page: 1,
      pageSize: 50,
      total: logs.length,
      totalPages: 1,
      sources: [],
      logs,
      stats: { total: logs.length, byLevel: { info: logs.length }, oldestTimestamp: null },
      level,
      query: '',
      autoScroll: true,
      error: null,
      logsKnown: true,
      canManage: true,
      readOnly: false,
    }
    const actions = {
      selectSource() {},
      changePage() {},
      changePageSize() {},
      selectLevel() {},
      changeQuery() {},
      changeAutoScroll() {},
      refresh() {},
      retry() {},
      clearAll() {},
      cleanup() {},
    }
    const render = () => {
      cursor = 0
      return mod.LogWorkbench({ state, actions, endRef: { current: null } })
    }
    return { mod, render }
  })
}

test('LogWorkbench gates DEBUG level filter and technical inspector details behind developerMode while offering copy/export to all users', async () => {
  const sampleLogs = [
    { id: 1, level: 'info', source: 'core', message: 'Bot started', timestamp: '2026-12-15T10:00:00.000Z' },
  ]
  const normal = await renderLogWorkbench({ developerMode: false, logs: sampleLogs })
  let tree = normal.render()
  assert.equal(nodes(tree).some(n => n.type === 'SelectField' && n.props['aria-label'] === '日志级别'), false, 'redundant level dropdown is removed in favor of the pill bar')
  const normalPillBar = nodes(tree).find(n => n.props?.role === 'group' && n.props['aria-label'] === '日志概况')
  const normalPills = nodes(normalPillBar).filter(n => n.type === 'button').map(n => text(n))
  assert.equal(normalPills.some(label => label.includes('Debug')), false, 'DEBUG pill is hidden in normal mode')
  assert.ok(normalPills.some(label => label.includes('Warn')), 'Warn pill is visible in normal mode')
  assert.ok(nodes(tree).some(n => n.type === 'Button' && text(n).includes('复制最近日志')), 'normal users can copy recent logs')
  assert.ok(nodes(tree).some(n => n.type === 'Button' && text(n).includes('导出日志')), 'normal users can export logs')

  const inspectorNormal = normal.mod.LogInspector({ log: sampleLogs[0], offPage: false, developerMode: false, onFilterSource() {}, onClose() {} })
  assert.equal(text(inspectorNormal).includes('技术字段'), false, 'technical fields stay hidden in normal mode')
  assert.equal(text(inspectorNormal).includes('原始事件'), false, 'raw event block stays hidden in normal mode')

  const dev = await renderLogWorkbench({ developerMode: true, logs: sampleLogs })
  tree = dev.render()
  assert.equal(nodes(tree).some(n => n.type === 'SelectField' && n.props['aria-label'] === '日志级别'), false, 'redundant level dropdown stays removed in developer mode')
  const devPillBar = nodes(tree).find(n => n.props?.role === 'group' && n.props['aria-label'] === '日志概况')
  const devPills = nodes(devPillBar).filter(n => n.type === 'button').map(n => text(n))
  assert.ok(devPills.some(label => label.includes('Debug')), 'DEBUG pill is available in developer mode')

  const inspectorDev = dev.mod.LogInspector({ log: sampleLogs[0], offPage: false, developerMode: true, onFilterSource() {}, onClose() {} })
  assert.ok(text(inspectorDev).includes('技术字段'), 'technical fields appear in developer mode')
  assert.ok(text(inspectorDev).includes('原始事件'), 'raw event block appears in developer mode')
})

test('Dashboard gates low-level 重载依赖 behind developerMode while keeping 重启 accessible to everyone', async () => {
  const dashboardSource = await source('pages/dashboard.tsx')
  assert.match(dashboardSource, /const canRestart = hasConsolePermission\('ops\.restart', access\)/)
  assert.match(dashboardSource, /const canReinstall = developerMode && canRestart && hasConsolePermission\('plugin\.manage', access\)/)
})
