import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { pageRuntime, nodes } from './helpers/inference-page-runtime.mjs'
import { localeModule } from './locale-fixture.mjs'
import { loadEnglishCatalog, translate } from '../console-ui/src/i18n/locale.mjs'
import { CONSOLE_PATHS } from '../console-ui/src/console-routes.mjs'
import { freshOnboarding } from '../console-ui/src/utils/console-auth-model.mjs'
import * as onboardingModel from '../console-ui/src/pages/onboarding/onboarding-model.mjs'
import * as onboardingReads from '../console-ui/src/pages/onboarding/onboarding-reads.mjs'

function text(node) {
  return Array.isArray(node)
    ? node.map(text).join('')
    : node && typeof node === 'object'
      ? text(node.props?.children)
      : typeof node === 'string' || typeof node === 'number'
        ? String(node)
        : ''
}

test('onboarding-model provides 7 popular channels and 3-step live completion tracking', () => {
  assert.deepEqual(
    onboardingModel.POPULAR_CHANNELS.map(c => c.label),
    ['QQ', 'ICQQ', 'Telegram', 'Discord', 'Slack', '飞书', '企微'],
  )

  // Live helpers
  assert.equal(onboardingModel.hasConfiguredAiModel(null, null), false)
  assert.equal(
    onboardingModel.hasConfiguredAiModel({ data: { purposes: { defaults: { chat: 'profile-1' } } } }),
    true,
  )
  assert.equal(
    onboardingModel.hasConfiguredAiModel({ data: { profiles: { p1: { model: 'gpt-4o-mini' } } } }),
    true,
  )
  assert.equal(onboardingModel.hasConfiguredAiModel(null, { data: { total: 1 } }), true)

  assert.deepEqual(
    onboardingModel.summarizeLiveChannels([
      { adapter: 'sandbox', status: 'online', connected: true },
      { adapter: 'telegram', status: 'online', connected: true },
      { adapter: 'qq', status: 'offline', connected: false },
    ]),
    { onlineChannelCount: 1, installedAdapters: ['qq', 'telegram'], sandboxInstalled: true, sandboxMessageCount: null },
  )

  // Fresh state: 0/3 done, next step is sandbox
  const initial = onboardingModel.buildOnboardingSteps(freshOnboarding(), {})
  assert.equal(initial.completedCount, 0)
  assert.equal(initial.totalCount, 3)
  assert.equal(initial.progressPercent, 0)
  assert.equal(initial.nextStepId, 'sandbox')
  assert.deepEqual(initial.steps.map(s => s.title), ['先聊一句试试', '接入 AI 模型', '连上你的聊天渠道'])
  assert.deepEqual(initial.steps.map(s => s.to), ['/sandbox', '/ai', '/marketplace'])

  // Live Host signals mark AI and Channel steps done automatically
  const partial = onboardingModel.buildOnboardingSteps(freshOnboarding(), {
    sandboxVisited: true,
    aiConfigured: true,
    onlineChannelCount: 2,
  })
  assert.equal(partial.completedCount, 3)
  assert.equal(partial.progressPercent, 100)
  assert.equal(partial.allDone, true)
  assert.equal(partial.nextStepId, null)
})

test('onboarding sandbox step only asks for free-text 「你好」 once an AI model is configured', async () => {
  await loadEnglishCatalog()
  // Without AI the bot answers commands only; 「你好」 gets no reply (inbound outcome not_addressed).
  const withoutAi = onboardingModel.buildOnboardingSteps(freshOnboarding(), {})
  const sandboxWithoutAi = withoutAi.steps.find(step => step.id === 'sandbox')
  assert.doesNotMatch(sandboxWithoutAi.description, /你好/)
  assert.match(sandboxWithoutAi.description, /\/hello/)

  const skippedAi = onboardingModel.buildOnboardingSteps(
    { ...freshOnboarding(), steps: { ...freshOnboarding().steps, ai: 'skipped' } },
    {},
  )
  assert.match(skippedAi.steps.find(step => step.id === 'sandbox').description, /\/hello/)
  assert.doesNotMatch(skippedAi.steps.find(step => step.id === 'sandbox').description, /你好/)

  const savedAi = onboardingModel.buildOnboardingSteps(
    { ...freshOnboarding(), steps: { ...freshOnboarding().steps, ai: 'done' } },
    {},
  )
  assert.match(savedAi.steps.find(step => step.id === 'sandbox').description, /「你好」/)

  const withAi = onboardingModel.buildOnboardingSteps(freshOnboarding(), { aiConfigured: true })
  assert.match(withAi.steps.find(step => step.id === 'sandbox').description, /「你好」/)

  for (const summary of [withoutAi, withAi]) {
    const description = summary.steps.find(step => step.id === 'sandbox').description
    assert.notEqual(translate('en', description), description, 'sandbox copy has an English translation')
  }
})

test('OnboardingPage renders live completion badges, popular channel actions, and escape hatch to dashboard', async () => {
  const navigated = []
  const marked = []
  const runtime = pageRuntime()
  const jsxRuntime = {
    jsx: (type, props, key) => ({ type, props, key }),
    jsxs: (type, props, key) => ({ type, props, key }),
    Fragment: 'fragment',
  }
  const src = await readFile(new URL('../console-ui/src/pages/onboarding/index.tsx', import.meta.url), 'utf8')
  const code = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const mod = { exports: {} }
  const deps = {
    react: runtime.api,
    'react/jsx-runtime': jsxRuntime,
    'react-router-dom': { Link: 'link', useHref: to => `/base${to}`, useNavigate: () => (to) => navigated.push(to) },
    'lucide-react': new Proxy({}, { get: () => 'icon' }),
    '../../i18n': localeModule,
    '@zhin.js/ui': {
      Button: 'button',
      Card: 'card',
      CardContent: 'card-content',
      CardHeader: 'card-header',
      CardTitle: 'card-title',
      PageHeader: 'page-header',
      PageShell: 'page-shell',
      StatusBadge: 'status-badge',
      Tile: 'tile',
    },
    '../../components/StatusState': { StatusState: 'status-state' },
    '../../hooks/use-console-session': { useConsoleSession: () => null },
    '../../hooks/use-console-access': { useConsoleAccess: () => null },
    '../../utils/console-access.mjs': { hasConsolePermission: () => true },
    '../../utils/console-session.mjs': { currentOnboarding: () => freshOnboarding() },
    '../../utils/onboarding-store': { markOnboarding: async (...args) => { marked.push(args); return { saved: 'host' } } },
    '../../utils/auth': {
      apiFetch: async (url) => {
        if (url === '/api/agent/inference') {
          return Response.json({ success: true, data: { purposes: { defaults: { chat: 'p-chat' } } } })
        }
        return Response.json({ success: true, data: { total: 0 } })
      },
    },
    '../../utils/console-rpc': {
      requestConsole: async () => [
        { adapter: 'sandbox', status: 'online', connected: true },
        { adapter: 'telegram', status: 'online', connected: true },
      ],
    },
    '../../contracts/zhin-console': { CONSOLE_REST: { INTROSPECTION: '/api/introspection' }, ENDPOINT_RPC: { LIST: 'endpoint.list' } },
    '../../console-routes.mjs': { CONSOLE_PATHS, adapterHref: id => `/scope/${id}` },
    '../../hooks/use-instance-recovery': { useInstanceRecovery: () => {} },
    './adapter-install': { AdapterInstallSection: 'adapter-install' },
    './onboarding-model.mjs': onboardingModel,
    './onboarding-reads.mjs': onboardingReads,
    './onboarding.css': {},
    '../admin-pages.css': {},
  }
  new Function('require', 'module', 'exports', code)(
    (name) => {
      assert.ok(name in deps, `unexpected onboarding dep: ${name}`)
      return deps[name]
    },
    mod,
    mod.exports,
  )

  runtime.mount(() => ({ type: mod.exports.default, props: {} }))
  try {
    await runtime.settle()
    const all = nodes(runtime.value)

    // Uses ADR 0063 primitives: Card, Tile, Button, StatusBadge
    assert.ok(all.some(n => n.type === 'card'))
    assert.ok(all.some(n => n.type === 'tile'))
    assert.ok(all.some(n => n.type === 'status-badge'))

    // Live Host status: AI configured + Telegram online -> all 3 steps complete
    const stepNodes = all.filter(n => n.type === 'li' && n.props?.['data-onboarding-step'])
    assert.equal(stepNodes.length, 3)
    assert.equal(stepNodes[1].props['data-done'], 'true', 'AI step live-detected as done')
    assert.equal(stepNodes[2].props['data-done'], 'true', 'Channel step live-detected as done')
    assert.match(text(stepNodes[2]), /1 个渠道在线/)

    // Installed channel (Telegram) links directly to /scope/telegram
    assert.ok(all.some(n => n.type === 'link' && n.props?.to === '/scope/telegram'))

    // Clicking an uninstalled channel (QQ) selects its package for AdapterInstallSection
    const qqBtn = all.find(n => n.type === 'button' && n.props?.className === 'console-onboarding-channel-pill' && text(n).includes('QQ'))
    assert.ok(qqBtn)
    qqBtn.props.onClick()
    runtime.render()
    const installer = nodes(runtime.value).find(n => n.type === 'adapter-install')
    assert.equal(installer?.props?.selectedPackage, '@zhin.js/adapter-qq')

    // Escape hatch navigates directly to /dashboard
    const header = nodes(runtime.value).find(n => n.type === 'page-header')
    const skipBtn = nodes(header?.props?.actions).find(n => n.type === 'button' && text(n).includes('跳过，直接进入总览'))
    assert.ok(skipBtn)
    skipBtn.props.onClick()
    assert.deepEqual(navigated, [CONSOLE_PATHS.dashboard])
    assert.deepEqual(marked, [['finish', 'done']])
  } finally {
    runtime.unmount()
  }
})

test('onboarding and welcome pages contain zero internal jargon and zero hardcoded hex colors in onboarding.css', async () => {
  const jargon = /查看聊天账号|Agent 绑定|协议端|运行代|\bRuntime\b|\bEndpoint\b/
  const files = [
    '../console-ui/src/pages/onboarding/index.tsx',
    '../console-ui/src/pages/onboarding/adapter-install.tsx',
    '../console-ui/src/pages/onboarding/onboarding-model.mjs',
    '../console-ui/src/pages/welcome-use-case.tsx',
    '../console-ui/src/pages/welcome-use-case-model.mjs',
  ]
  for (const rel of files) {
    const content = await readFile(new URL(rel, import.meta.url), 'utf8')
    // Strip code comments and import lines to check user-facing copy cleanly
    const stripped = content
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/^\s*import\s+.*$/gm, '')
    assert.doesNotMatch(stripped, jargon, `${rel} should not contain internal jargon`)
  }

  const css = await readFile(new URL('../console-ui/src/pages/onboarding/onboarding.css', import.meta.url), 'utf8')
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, 'onboarding.css must not use hardcoded hex colors')
})
