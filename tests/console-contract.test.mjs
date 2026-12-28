import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import test from 'node:test'

const ROOT = new URL('..', import.meta.url).pathname
const SOURCE_ROOT = join(ROOT, 'console-ui', 'src')

function sourceFiles(directory = SOURCE_ROOT) {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(?:ts|tsx)$/.test(name) ? [path] : []
  })
}

function sourceText(path) {
  return readFileSync(path, 'utf8')
}

test('Console does not call removed Zhin APIs or legacy Endpoint aliases', () => {
  const removed = [
    '/api/agent/orchestration',
    'endpoint:list',
    'endpoint:info',
    'endpoint:sendMessage',
    'endpoint:friends',
    'endpoint:groups',
    'endpoint:channels',
    'endpoint:deleteFriend',
    'endpoint:groupMembers',
    'endpoint:groupKick',
    'endpoint:groupMute',
    'endpoint:groupAdmin',
    'endpoint:requests',
    'endpoint:inboxMessages',
    'endpoint:inboxRequests',
    'endpoint:inboxNotices',
  ]

  for (const path of sourceFiles()) {
    const source = sourceText(path)
    for (const token of removed) {
      assert.equal(
        source.includes(token),
        false,
        `${relative(ROOT, path)} still references removed API ${token}`,
      )
    }
  }
})

test('built-in Agent navigation exposes Workbench, Workroom board/catalog and Sessions', () => {
  const source = sourceText(join(SOURCE_ROOT, 'registerBuiltinShell.tsx'))
  assert.match(source, /path: P\.agentWorkbench,/)
  assert.match(source, /path: P\.aiWorkrooms,/)
  assert.match(source, /path: P\.aiWorkroomCatalog,/)
  assert.match(source, /path: P\.agentSessions,/)
  assert.match(source, /path: P\.aiWorkroomCatalog,[\s\S]*?hideInMenu: true/)
  assert.doesNotMatch(source, /\/agent\/(?:studio|orchestration)/)
})

test('work-oriented navigation preserves ordinary-user names and legacy plugin groups', () => {
  const source = sourceText(join(SOURCE_ROOT, 'registerBuiltinShell.tsx'))
  const taxonomy = sourceText(join(SOURCE_ROOT, 'navigation-taxonomy.ts'))
  // Published plugin groups remain compatible; builtin placement follows the approved work navigation.
  assert.match(taxonomy, /BOT: '机器人'/)
  assert.match(taxonomy, /ADVANCED: '高级'/)
  assert.match(taxonomy, /'\/sandbox': \{ group: NAV_GROUPS\.WORK/)
  const routeGroup = (key) => {
    const token = key.startsWith("'") ? `path: ${key},` : `path: P.${key},`
    const start = source.indexOf(token)
    assert.notEqual(start, -1, key)
    const block = source.slice(start, source.indexOf('})', start))
    return { name: /name: '([^']+)'/.exec(block)?.[1], group: /group: NAV_GROUPS\.(\w+)/.exec(block)?.[1], hidden: /hideInMenu: true/.test(block) }
  }
  const primary = {
    dashboard: ['总览', 'OVERVIEW'],
    agentSessions: ['聊天记录', 'WORK'],
    "'/schedules'": ['定时任务', 'WORK'],
    "'/ai'": ['AI 中心', 'AI'],
    plugins: ['插件中心', 'PLUGINS'],
    "'/config'": ['系统设置', 'SETTINGS'],
  }
  for (const [key, [name, group]] of Object.entries(primary)) assert.deepEqual(routeGroup(key), { name, group, hidden: false })
  assert.deepEqual(routeGroup('marketplace'), { name: '功能商店', group: 'PLUGINS', hidden: true })
  assert.deepEqual(routeGroup('aiAmbient'), { name: '群聊插话', group: 'AI', hidden: true })
  assert.match(source, /path: P\.aiAmbient,[\s\S]*?requiredPermissions: \[AMBIENT_STATUS_PERMISSION\]/)
  assert.deepEqual(routeGroup('aiSkills'), { name: '技能助手', group: 'AI', hidden: true })
  assert.match(source, /path: P\.aiSkills,[\s\S]*?requiredPermissions: \[SKILLS_STATUS_PERMISSION\]/)
  assert.equal(routeGroup('agentWorkbench').group, 'AI')
  // 决策回放挂在「AI 中心」下（ADR 0036 切片 C），不进菜单，入口在机器人状态页
  assert.deepEqual(routeGroup('agentReplay'), { name: '决策回放', group: 'AI', hidden: true })
  assert.match(source, /path: P\.agentReplay,[\s\S]*?parent: '\/ai',[\s\S]*?requiredPermissions: \[REPLAY_PERMISSION\]/)
  assert.match(sourceText(join(SOURCE_ROOT, 'pages', 'agent-workbench.tsx')), /to="\/agent\/replay"/)
  for (const key of ['logs', 'opsConfig', 'opsEnv', 'opsSelfCheck']) assert.equal(routeGroup(key).group, 'SETTINGS', key)
  for (const key of ['introspection', 'permissions', 'opsFiles', 'opsDatabase', 'opsInstance', 'opsTerminal']) assert.equal(routeGroup(key).group, 'DEVELOPER', key)
  for (const key of ['features', 'featureGlobal']) assert.equal(routeGroup(key).group, 'FEATURES', key)
  assert.deepEqual(routeGroup('scenarioLab'), { name: '消息试验台', group: 'DEVELOPER', hidden: true })
  assert.doesNotMatch(source, /'对话分支'|'Agent 概览'|judge|decision|TypeSafe|shadow/)
  const entries = sourceText(join(SOURCE_ROOT, 'bootstrap', 'loadConsoleEntries.ts'))
  // Placement (ADR 0063 决策 3) reads what `/entries` declared for the page's path.
  assert.match(entries, /planPluginRoute\(route, pageDescriptors\.get\(route\.path\), \{ adapterKey \}\)/)
  const layout = sourceText(join(SOURCE_ROOT, 'layouts', 'dashboard.tsx'))
  assert.match(layout, /canSeeRoute\(r, access\)/)
  assert.match(layout, /resolveNavigationLocation\(/)
})

test('Command Center exposes task-oriented actions in addition to route navigation', () => {
  const source = sourceText(join(SOURCE_ROOT, 'components', 'ConsoleCommandCenter.tsx'))
  assert.match(source, /QUICK_ACTIONS/)
  assert.match(source, /快捷动作/)
  assert.match(source, /查看错误日志/)
  assert.match(source, /试运行命令/)
  assert.match(source, /预览消息组件/)
  assert.match(source, /搜索页面或执行动作/)
  // /logs keeps its filters in the URL; the viewer it renders (shared with the bottom log panel) reads them as props.
  const page = sourceText(join(SOURCE_ROOT, 'pages', 'logs.tsx'))
  assert.match(page, /useSearchParams/)
  assert.match(page, /<LogViewer params=\{searchParams\} onParamsChange=\{next => setSearchParams\(next, \{ replace: true \}\)\} \/>/)
  const logs = sourceText(join(SOURCE_ROOT, 'pages', 'logs', 'LogViewer.tsx'))
  assert.match(logs, /historyQuery\(params\)/)
  assert.doesNotMatch(logs, /useSearchParams|useLocation|useNavigate/, 'the viewer never touches the location itself')
  assert.match(logs, /logsInFlightRef/)
  assert.match(logs, /statsInFlightRef/)
  assert.match(logs, /LOG_STATS_TIMEOUT_MS/)
  assert.match(logs, /invalidateLogReads/)
  assert.match(logs, /data\.deletedCount/)
  assert.doesNotMatch(logs, /data\.data\.deletedCount/)
  assert.match(logs, /setTimeout\(\(\) => void poll\(\), 3000\)/)
  assert.doesNotMatch(logs, /setInterval/)
})

test('Dashboard fails closed from loading into a navigable degraded control plane', () => {
  const source = sourceText(join(SOURCE_ROOT, 'pages', 'dashboard.tsx'))
  assert.match(source, /DASHBOARD_REQUEST_TIMEOUT_MS/)
  assert.match(source, /AbortSignal\.timeout/)
  assert.match(source, /Host 暂时不可达/)
  assert.match(source, /控制面仍可继续使用/)
  assert.match(source, /setStats\(null\)/)
  assert.match(source, /setSystemStatus\(null\)/)
})

test('introspection surface is the exact current Host capability set', () => {
  const source = sourceText(join(SOURCE_ROOT, 'contracts', 'zhin-console.ts'))
  for (const kind of ['commands', 'middlewares', 'components', 'endpoints', 'bindings', 'tools', 'prompt-sections', 'mcp']) {
    assert.match(source, new RegExp(`\\| '${kind}'`))
  }
  assert.match(source, /COMPONENT_PREVIEW: '\/api\/introspection\/components\/render'/)
})

test('runtime capabilities use purpose-built views with a shared inspector', () => {
  const page = sourceText(join(SOURCE_ROOT, 'pages', 'introspection', 'index.tsx'))
  const explorer = sourceText(join(SOURCE_ROOT, 'pages', 'introspection', 'CapabilityExplorer.tsx'))

  assert.match(page, /CapabilityExplorer/)
  assert.doesNotMatch(page, /<table/)
  assert.match(explorer, /命令目录/)
  assert.match(explorer, /执行管线/)
  assert.match(explorer, /组件画廊/)
  assert.match(explorer, /Agent 关系/)
  assert.match(explorer, /提示词片段目录/)
  assert.match(explorer, /contentChars/)
  assert.doesNotMatch(explorer, /entry\.item\.content\b/)
  assert.match(explorer, /aria-label=\{i18n\.t\("能力详情"\)\}/)
  assert.match(explorer, /<JsonViewer value=\{item\}/)
  const jsonViewer = sourceText(join(SOURCE_ROOT, 'pages', 'introspection', 'JsonViewer.tsx'))
  assert.match(jsonViewer, /查看 JSON 原文/)
  assert.match(jsonViewer, /highlightCode\(source, 'json'\)/)
  assert.match(explorer, /\/agent\/workbench/)
  assert.match(explorer, /Preserve that projection order/)
  assert.doesNotMatch(explorer, /sort\(\(a, b\).*item\.order/)
  assert.match(explorer, /console-runtime-binding-provider/)
  assert.match(page, /error && !data \? null : \(/)
  const model = sourceText(join(SOURCE_ROOT, 'pages', 'introspection', 'capability-model.ts'))
  assert.match(model, /interface CapabilityRowMap/)
  assert.match(model, /commands: CommandRow/)
  assert.match(model, /middlewares: MiddlewareRow/)
  assert.match(model, /'prompt-sections': PromptSectionRow/)
  assert.match(explorer, /entriesForKind/)
  assert.match(explorer, /CollectionProps<'commands'>/)
  assert.match(explorer, /CollectionProps<'mcp'>/)
  assert.match(explorer, /CollectionProps<'prompt-sections'>/)
})

test('operations pages form a URL-addressable diagnostic loop', () => {
  const page = sourceText(join(SOURCE_ROOT, 'pages', 'logs.tsx'))
  const logs = sourceText(join(SOURCE_ROOT, 'pages', 'logs', 'LogViewer.tsx'))
  const workbench = sourceText(join(SOURCE_ROOT, 'pages', 'logs', 'LogWorkbench.tsx'))
  const plugin = sourceText(join(SOURCE_ROOT, 'pages', 'plugin-detail.tsx'))
  const cron = sourceText(join(SOURCE_ROOT, 'pages', 'cron.tsx'))

  assert.match(page, /useSearchParams\(\)/)
  assert.match(page, /params=\{searchParams\}/)
  assert.match(logs, /historyQuery\(params\)/)
  assert.match(logs, /paramsRef/)
  assert.match(logs, /LogWorkbench/)
  assert.match(workbench, /日志详情/)
  assert.match(workbench, /全部历史来源/)
  assert.match(workbench, /历史事件/)
  assert.match(workbench, /\/introspection\?tab=/)
  assert.match(workbench, /debug:/)
  assert.match(workbench, /getLevelMeta/)
  assert.match(workbench, /id:String\(log\.id\)/)
  assert.doesNotMatch(workbench, /logIdentity\(log\).*index/)
  assert.doesNotMatch(workbench, /\.slice\(0, 8\)/)
  assert.match(workbench, /copyState === 'failed'/)
  assert.match(logs, /statsInFlightRef/)
  assert.match(logs, /logSnapshot/)
  // Both keep the /logs?q= deep link for principals without the panel, and open the bottom log panel with the same filter otherwise.
  assert.match(plugin, /\/logs\?q=/)
  assert.match(cron, /\/logs\?q=/)
  assert.match(plugin, /logPanel\.open\(\{ q: title \}\)/)
  assert.match(cron, /logPanel\.open\(\{ q: 'schedule' \}\)/)
})

test('the shared shell adapts across PC, Pad and Phone widths', () => {
  const layout = sourceText(join(SOURCE_ROOT, 'layouts', 'dashboard.tsx'))
  const design = sourceText(join(SOURCE_ROOT, 'design-system.css'))
  const grids = ['pages/scope/overview-panels.tsx', 'pages/plugins.tsx', 'pages/marketplace.tsx']
    .map((path) => sourceText(join(SOURCE_ROOT, path))).join('\n')

  assert.match(layout, /console-content-frame/)
  assert.doesNotMatch(layout, /max-w-7xl/)
  // Content and the top bar share one column: the library's `data` width, 1280px (console-ui 1.3.0),
  // with the library's page padding (16 / 24 / 32). The Console no longer pins 90rem.
  assert.doesNotMatch(design, /--console-content-max:/)
  assert.doesNotMatch(design, /90rem|120rem/)
  assert.match(design, /\.console-content-frame \{\s*max-width: none;/)
  assert.match(layout, /console-sidebar/)
  assert.match(layout, /console-topbar/)
  const shell = sourceText(join(SOURCE_ROOT, 'shell.css'))
  assert.match(shell, /var\(--console-page-padding-inline\)/)
  assert.match(shell, /@media \(width < 64rem\)/)
  assert.match(shell, /@media \(width < 48rem\)/)
  assert.match(grids, /2xl:grid-cols-4/)
})

test('the Sandbox playground ships its own styles: the Console keeps no copy (adapter-sandbox >= 1.2.0)', () => {
  // @zhin.js/adapter-sandbox 1.2.0 styles its remote Entry itself (console-ui components), so the
  // Console's copy of the old Agent playground stylesheet and its Tailwind class contract are gone.
  assert.equal(existsSync(join(SOURCE_ROOT, 'agent-playground.css')), false)
  assert.equal(existsSync(join(SOURCE_ROOT, 'remote-entry-style-contract.ts')), false)
  const clientStyles = sourceText(join(ROOT, 'client', 'style.css'))
  assert.doesNotMatch(clientStyles, /agent-playground/)
  const readme = sourceText(join(ROOT, 'README.md'))
  assert.match(readme, /@zhin\.js\/adapter-sandbox[^\n]*1\.2\.0/)
})

test('Console shell only consumes public route metadata', () => {
  const layout = sourceText(join(SOURCE_ROOT, 'layouts', 'dashboard.tsx'))
  const routes = sourceText(join(SOURCE_ROOT, 'registerBuiltinShell.tsx'))
  assert.doesNotMatch(layout, /meta\?\.flush|"flush"|'flush'/)
  assert.doesNotMatch(routes, /flush\s*:/)
})

test('Endpoint transport uses canonical endpointKey and the public typed client event API', () => {
  const endpointSources = [
    'pages/endpoint-detail/useMessageHistory.ts',
    'pages/endpoint-detail/useEndpointConsole.tsx',
    'pages/endpoint-detail/useChannelManager.tsx',
    'pages/endpoint-detail/useGroupActions.ts',
    'pages/endpoint-detail/conversation-labels.ts',
  ].map((path) => sourceText(join(SOURCE_ROOT, path))).join('\n')
  assert.doesNotMatch(endpointSources, /data:\s*\{\s*adapter,\s*endpointId(?:\s*[,}])/)
  assert.match(endpointSources, /endpointKey/)

  const push = sourceText(join(SOURCE_ROOT, 'utils', 'endpoint-push.ts'))
  assert.match(push, /getConsoleTransport/)
  assert.match(push, /onConsoleEvent\(/)
  assert.match(push, /onConsoleEventRecoveryGap\(/)
  assert.match(push, /KnownConsoleEventEnvelope/)
  assert.doesNotMatch(push, /zhin-console-bot-push|zhin-console-event-recovery-gap/)
  assert.doesNotMatch(push, /addEventListener|dispatchEvent|callbacks/)
  assert.equal(sourceFiles().some((path) => path.endsWith('/sse-bridge.ts')), false)
  const history = sourceText(join(SOURCE_ROOT, 'pages', 'endpoint-detail', 'useMessageHistory.ts'))
  assert.match(history, /subscribeConsoleRecoveryGap/)
  const endpointConsole = sourceText(join(SOURCE_ROOT, 'pages', 'endpoint-detail', 'useEndpointConsole.tsx'))
  assert.match(endpointConsole, /subscribeConsoleRecoveryGap/)
  assert.match(endpointConsole, /loadRequestsFromServer\(\)/)
  assert.match(endpointConsole, /loadNoticesFromServer\(\)/)
  assert.match(endpointConsole, /loadInboxRequests\(false\)/)
  assert.match(endpointConsole, /loadInboxNotices\(false\)/)
  assert.match(endpointConsole, /unreadOnly:\s*true/)
  // The connection test lives in the 接入 tab (scope/endpoint-access.tsx), not in the chat workspace.
  const access = sourceText(join(SOURCE_ROOT, 'pages', 'scope', 'endpoint-access.tsx'))
  assert.match(access, /'endpoint\.test'/)
  assert.doesNotMatch(endpointConsole, /endpoint\.test/)
  assert.match(history, /loadInboxMessages\(\)/)
})

test('plugin package changes are gateway transactions with a plan, and config validation stays', () => {
  const marketplace = sourceText(join(SOURCE_ROOT, 'pages', 'marketplace.tsx'))
  const detail = sourceText(join(SOURCE_ROOT, 'pages', 'plugin-detail.tsx'))
  const action = sourceText(join(SOURCE_ROOT, 'pages', 'PackageAction.tsx'))
  const model = sourceText(join(SOURCE_ROOT, 'pages', 'plugin-package-model.mjs'))
  const config = sourceText(join(SOURCE_ROOT, 'components', 'PluginConfigForm', 'index.tsx'))

  // ADR 0054 §4: the instance-side install path is gone from every page.
  for (const text of [marketplace, detail, action, model]) assert.doesNotMatch(text, /'plugin:(?:install|update|uninstall|plan-install|plan-update|plan-uninstall)'/)
  assert.match(marketplace, /packageAction\.prepare\('install'/)
  assert.match(action, /GATEWAY_RPC\.PACKAGES_PLAN/)
  assert.match(action, /GATEWAY_RPC\.PACKAGES_LIST/)
  assert.match(model, /GATEWAY_RPC\.PACKAGES_INSTALL/)
  assert.match(model, /GATEWAY_RPC\.PACKAGES_UPDATE/)
  assert.match(model, /GATEWAY_RPC\.PACKAGES_UNINSTALL/)
  assert.match(action, /useActionReceipt/)
  assert.match(action, /ConfigurationNeedsPanel/)
  assert.match(detail, /plugin:diagnose/)
  assert.match(config, /plugin:validate-config/)
  assert.match(config, /missingEnv/)
})

test('Workroom records read the Engagement projection the current Host serves', () => {
  const source = sourceText(join(SOURCE_ROOT, 'pages', 'workrooms.tsx'))
  const contract = sourceText(join(SOURCE_ROOT, 'contracts', 'zhin-console.ts'))
  // ADR 0048 replaced Run/Task/Assignment with Engagements; the removed REST path must not return.
  for (const text of [source, contract]) assert.doesNotMatch(text, /agent\/workroom\/runs|WORKROOM_RUNS|workroom\.profile/)
  assert.match(source, /useEngagements\(ENGAGEMENT_LIMIT\)/)
  assert.match(source, /useEngagementDetail\(selectedId\)/)
  assert.match(source, /useVenues\(\)/)
  assert.match(source, /from '@zhin\.js\/client'/)
})

test('Workroom selection is represented by engagementId in the URL', () => {
  const source = sourceText(join(SOURCE_ROOT, 'pages', 'workrooms.tsx'))
  assert.match(source, /searchParams\.get\('engagementId'\)/)
  assert.match(source, /setSearchParams\(\{ engagementId: item\.engagementId \}\)/)
})

test('Workroom read errors never masquerade as an empty record list', () => {
  const source = sourceText(join(SOURCE_ROOT, 'pages', 'workrooms.tsx'))
  assert.match(source, /\) : error \? \(\s*<StatusState error=\{error\}[^\n]*permissions=\{\['agent\.view'\]\}[^\n]*onRetry=\{refresh\} \/>/)
  assert.match(source, /\) : error \? \([\s\S]*<StatusState error=\{error\}[\s\S]*\) : \([\s\S]*还没有协作记录/)
  assert.match(source, /detail\.summary\.engagementId === selectedId/)
})

test('Workroom configuration uses the runtime Catalog CAS contract', () => {
  const contract = sourceText(join(SOURCE_ROOT, 'contracts', 'zhin-console.ts'))
  assert.match(contract, /WORKROOMS_GET: 'workrooms:get'/)
  assert.match(contract, /WORKROOMS_SET: 'workrooms:set'/)
  const source = sourceText(join(SOURCE_ROOT, 'pages', 'workroom-catalog.tsx'))
  assert.match(source, /type: CONSOLE_RPC\.WORKROOMS_GET/)
  assert.match(source, /type: CONSOLE_RPC\.WORKROOMS_SET/)
  assert.match(source, /expectedRevision: catalog\.revision/)
  assert.match(source, /restartRequired: false/)
  assert.doesNotMatch(source, /config:set|ai\.workrooms/)
})

test('Workroom members can bind a dedicated message projection Endpoint', () => {
  const source = sourceText(join(SOURCE_ROOT, 'pages', 'workroom-catalog.tsx'))
  assert.match(source, /messageRoute\?: WorkroomMessageRoute/)
  assert.match(source, /消息出口投影/)
  assert.match(source, /继承主空间 Endpoint/)
  assert.match(source, /parseEndpointRouteKey\(selected\)/)
  assert.match(source, /validateWorkroomMessageRoutes/)
  assert.match(source, /firstMessageRouteIssue/)
  assert.match(source, /aria-invalid/)
  assert.doesNotMatch(source, /Promise\.allSettled/)
  assert.match(source, /const endpointRequest = requestConsole/)
  assert.match(source, /setLoading\(false\)[\s\S]*await endpointRequest/)
  assert.match(source, /useState<'loading' \| 'ready' \| 'error'>\('loading'\)/)
  assert.match(source, /validateKnownEndpoints: endpointInventoryState === 'ready'/)
  assert.match(source, /endpoint\.connected \? ' · online' : ' · offline'/)
  assert.match(source, /已由 .* 使用/)
})

test('mutation pages derive their read-only state from Host-reported permissions', () => {
  for (const [path, permission] of [
    ['pages/env.tsx', 'ops.env.write'],
    ['pages/files/files-page.tsx', 'ops.files.write'],
    ['pages/database/database-page.tsx', 'ops.database.write'],
    ['pages/agent-sessions.tsx', 'endpoint.operate'],
    ['pages/endpoint-detail/index.tsx', 'endpoint.operate'],
    ['pages/cron.tsx', 'ops.schedule.write'],
    ['pages/dashboard.tsx', 'agent.configure'],
    ['pages/workroom-catalog.tsx', 'agent.configure'],
  ]) {
    const source = sourceText(join(SOURCE_ROOT, path))
    // The account workspace checks at its account, so an account- or adapter-scoped binding counts (ADR 0049 §3).
    assert.ok(source.includes(`const readOnly = !hasConsolePermission('${permission}'`), `${path} must gate writes on ${permission}`)
  }
  const workspace = sourceText(join(SOURCE_ROOT, 'pages/endpoint-detail/index.tsx'))
  assert.match(workspace, /hasConsolePermission\('endpoint\.operate', undefined, target\?\.adapter && target\.endpointId\s*\? \{ kind: 'endpoint', adapter: target\.adapter, endpoint: target\.endpointId \}/)
})

test('demo mode is removed: no build flag, bootstrap, onboarding or demo-only branches remain', () => {
  const clientFiles = ['main.tsx', 'console-app/ConsoleView.tsx', 'host/ConsoleWebHost.tsx'].map(file => join(ROOT, 'client', file))
  for (const path of [...sourceFiles(), ...clientFiles, join(ROOT, 'farm.config.ts')]) {
    const source = sourceText(path)
    assert.doesNotMatch(source, /isDemoMode|VITE_DEMO_MODE|demo-mode|DemoOnboarding|runDemoBootstrap|__ZHIN_DEMO_MODE__/, relative(ROOT, path))
  }
  const config = sourceText(join(SOURCE_ROOT, 'pages', 'config.tsx'))
  assert.match(config.slice(config.indexOf('export default function ConfigPage()')), /return <EditableConfigPage \/>/)
  const pkg = JSON.parse(sourceText(join(ROOT, 'package.json')))
  assert.equal(pkg.scripts['dev:demo'], undefined)
  // The hosted demo deployment still runs build:demo; it must be the plain build, never a demo mode.
  assert.equal(pkg.scripts['build:demo'], 'farm build')
})

test('full config editor uses revision-checked source RPCs', () => {
  const source = sourceText(join(SOURCE_ROOT, 'hooks', 'useConfigSource.ts'))
  assert.match(source, /type: 'config:get-source'/)
  assert.match(source, /type: 'config:replace-source'/)
  assert.match(source, /expectedRevision: config\.revision/)
  assert.doesNotMatch(source, /config:(?:get|save)-yaml/)
})

test('released Zhin rich-message renderer is the single Markdown implementation', () => {
  const source = sourceText(join(SOURCE_ROOT, 'pages', 'endpoint-detail', 'MessageBody.tsx'))
  assert.match(source, /import \{ MarkdownContent, pickMediaRawUrl, resolveMediaSrc \} from '@zhin\.js\/client'/)
  assert.match(source, /import \{[^}]+\} from '@zhin\.js\/ui'/)
  assert.doesNotMatch(source, /function MarkdownContent\(/)
})

test('package manifest targets the released Zhin contract generation', () => {
  const manifest = JSON.parse(sourceText(join(ROOT, 'package.json')))
  // One SDK generation (zhin 1.11): the tilde ranges keep npm from resolving the unrelated client 2.x line
  // or a later minor that has not been checked against this Console.
  // client 1.5.26 pins @zhin.js/console 3.2.5 (the former console-protocol, console-contract and contract)
  // and @zhin.js/ui 1.3.6 (the former console-ui): one version of each in the lockfile.
  // @zhin.js/console and @zhin.js/ai both pin @zhin.js/kernel (which absorbed plugin-runtime and brings logger), so ai moves with them.
  assert.equal(manifest.dependencies['@zhin.js/client'], '~1.5.26')
  assert.equal(manifest.dependencies['@zhin.js/console'], '~3.2.5')
  assert.equal(manifest.dependencies['@zhin.js/ai'], '~1.9.28')
  // The component library (ADR 0063 P1a), published as @zhin.js/ui since 1.3.3.
  assert.equal(manifest.dependencies['@zhin.js/ui'], '~1.3.6')
  for (const retired of ['@zhin.js/console-protocol', '@zhin.js/console-ui', '@zhin.js/contract']) {
    assert.equal(retired in manifest.dependencies, false, `${retired} was merged or renamed`)
  }
  for (const [name, range] of Object.entries(manifest.dependencies)) {
    if (name.startsWith('@zhin.js/')) assert.match(range, /^~\d+\.\d+\.\d+$/, `${name} uses a tilde range`)
  }
  assert.equal(Object.keys(manifest.dependencies).some(name => name.startsWith('@zhin.js/client-')), false)
  const lock = sourceText(join(ROOT, 'pnpm-lock.yaml'))
  for (const name of ['client', 'console', 'ui', 'ai', 'kernel', 'logger', 'schedule']) {
    const versions = new Set([...lock.matchAll(new RegExp(`^  '@zhin\\.js/${name}@([^'(]+)`, 'gm'))].map(match => match[1]))
    assert.equal(versions.size, 1, `@zhin.js/${name} resolves to ${[...versions].join(', ')}`)
  }
  assert.doesNotMatch(lock, /@zhin\.js\/plugin-runtime@/, 'plugin-runtime was merged into kernel')
  assert.equal(sourceFiles().some(path => /@zhin\.js\/client-sdk|getWebSocketManager|useWebSocket\b/.test(sourceText(path))), false)
  assert.match(manifest.dependencies.zod, /^\^4\./)
})
