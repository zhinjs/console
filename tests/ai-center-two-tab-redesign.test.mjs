import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { pageRuntime, nodes } from './helpers/inference-page-runtime.mjs'
import { localeModule } from './locale-fixture.mjs'
import {
  aiHubViewParams,
  probeAgentAvailability,
  resolveAiHubView,
} from '../console-ui/src/pages/ai-hub-model.mjs'
import {
  AMBIENT_EAGERNESS_PRESETS,
  confidenceFromEagerness,
  eagernessFromConfidence,
} from '../console-ui/src/pages/ambient-engagement-model.mjs'
import {
  FOLLOW_CHAT_VALUE,
  UNSET_VALUE,
  modelCardStatus,
  summarizeMorePurposes,
} from '../console-ui/src/pages/inference/one-screen-model.mjs'
import * as inferenceModel from '../console-ui/src/pages/inference/model.mjs'
import * as ambientJudgeModel from '../console-ui/src/pages/inference/ambient-judge-model.mjs'
import { CONSOLE_PATHS } from '../console-ui/src/console-routes.mjs'

function text(node) {
  return Array.isArray(node)
    ? node.map(text).join('')
    : node && typeof node === 'object'
      ? text(node.props?.children)
      : typeof node === 'string' || typeof node === 'number'
        ? String(node)
        : ''
}

test('resolveAiHubView & aiHubViewParams route 2-tab views and legacy deep links without 404s', () => {
  assert.equal(resolveAiHubView(new URLSearchParams()), 'config')
  assert.equal(resolveAiHubView(new URLSearchParams('section=config')), 'config')
  assert.equal(resolveAiHubView(new URLSearchParams('section=policy')), 'config')
  assert.equal(resolveAiHubView(new URLSearchParams('section=ambient')), 'config')
  assert.equal(resolveAiHubView(new URLSearchParams('tab=ambient')), 'config')
  assert.equal(resolveAiHubView(new URLSearchParams('section=usage')), 'usage')
  assert.equal(resolveAiHubView(new URLSearchParams('tab=status&view=usage')), 'usage')
  assert.equal(resolveAiHubView(new URLSearchParams('section=advanced')), 'advanced')
  assert.equal(resolveAiHubView(new URLSearchParams('tab=accounts&account=acc-1')), 'advanced')
  assert.equal(resolveAiHubView(new URLSearchParams('tab=purposes&purpose=ambient')), 'advanced')
  assert.equal(resolveAiHubView(new URLSearchParams('section=replay')), 'replay')
  assert.equal(resolveAiHubView(new URLSearchParams('section=workrooms')), 'workrooms')

  assert.equal(aiHubViewParams(new URLSearchParams('section=usage'), 'config').toString(), '')
  assert.equal(aiHubViewParams(new URLSearchParams(), 'usage').toString(), 'section=usage')
  assert.equal(
    aiHubViewParams(new URLSearchParams(), 'advanced', { tab: 'accounts', account: 'acc-1' }).toString(),
    'section=advanced&tab=accounts&account=acc-1',
  )
})

test('compact ambient eagerness presets map cleanly between 保守/适中/积极 and minConfidence', () => {
  assert.deepEqual(
    AMBIENT_EAGERNESS_PRESETS.map((item) => [item.value, item.label, item.minConfidence]),
    [
      ['conservative', '保守', 0.75],
      ['balanced', '适中', 0.55],
      ['proactive', '积极', 0.35],
    ],
  )
  assert.equal(confidenceFromEagerness('conservative'), 0.75)
  assert.equal(confidenceFromEagerness('balanced'), 0.55)
  assert.equal(confidenceFromEagerness('proactive'), 0.35)
  assert.equal(eagernessFromConfidence(0.75), 'conservative')
  assert.equal(eagernessFromConfidence(0.8), 'conservative')
  assert.equal(eagernessFromConfidence(0.55), 'balanced')
  assert.equal(eagernessFromConfidence(undefined), 'balanced')
  assert.equal(eagernessFromConfidence(0.35), 'proactive')
  assert.equal(eagernessFromConfidence(0.3), 'proactive')
})

test('summarizeMorePurposes counts only user-facing slots and ignores the 5 internal auxiliary deciders', () => {
  const basePurposes = {
    defaults: { chat: 'p-chat' },
    decisions: {
      skills: { profile: 'p-dec', mode: 'active' },
      tools: { profile: 'p-dec', mode: 'active' },
      memory: { profile: 'p-dec', mode: 'active' },
      agents: { profile: 'p-dec', mode: 'active' },
      approval: { profile: 'p-dec', mode: 'active' },
    },
  }
  const untouched = summarizeMorePurposes(basePurposes, {}, [{ name: 'main' }])
  assert.equal(untouched.customizedCount, 0)
  assert.equal(untouched.showAgents, false)

  const customized = summarizeMorePurposes(
    {
      ...basePurposes,
      defaults: {
        chat: 'p-chat',
        summary: 'p-sum',
        perception: { profile: 'p-vis' },
        chatFallbacks: ['p-fb'],
      },
      agents: { briefing: 'p-brief' },
    },
    { profile: 'p-judge', mode: 'active' },
    [{ name: 'main' }, { name: 'briefing' }],
  )
  assert.equal(customized.summaryCustomized, true)
  assert.equal(customized.perceptionCustomized, true)
  assert.equal(customized.imageCustomized, false)
  assert.equal(customized.fallbacksCustomized, true)
  assert.equal(customized.ambientCustomized, true)
  assert.equal(customized.showAgents, true)
  assert.equal(customized.customizedAgents, 1)
  assert.equal(customized.customizedCount, 5)
})

test('buildQuickSetupPlan with setAsDefaultChat=false creates Service/Account/Profile without overwriting default chat', () => {
  const view = {
    rootId: '/host',
    ownerId: 'host',
    revision: 2,
    hostAdministrator: true,
    environmentReferences: 'console-owner',
    services: {},
    accounts: {},
    profiles: {},
    statuses: {},
    drivers: [
      {
        id: 'openai',
        owner: 'builtin/openai',
        contractVersion: '1',
        label: 'OpenAI',
        authentication: ['api-key'],
        modelContracts: [{ protocol: 'openai-compatible', kinds: ['language'] }],
      },
    ],
    deployment: [],
    purposes: { defaults: { chat: 'existing-chat' } },
  }
  let seq = 0
  const built = inferenceModel.buildQuickSetupPlan({
    view,
    driverId: 'openai',
    apiKey: 'sk-secondary',
    modelId: 'gpt-4o-mini',
    setAsDefaultChat: false,
    createId: (prefix) => `${prefix}-${++seq}`,
  })
  assert.equal(built.ok, true)
  assert.equal(Object.hasOwn(built.plan, 'purposes'), false)
  assert.ok(built.plan.profiles['profile-3'])
})

async function mountAiHubWithOptions({ developerMode = false, query = '' } = {}) {
  const runtime = pageRuntime()
  const jsxRuntime = {
    jsx: (type, props, key) => ({ type, props, key }),
    jsxs: (type, props, key) => ({ type, props, key }),
    Fragment: 'fragment',
  }
  const src = await readFile(new URL('../console-ui/src/pages/ai-hub.tsx', import.meta.url), 'utf8')
  const code = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const mod = { exports: {} }
  const deps = {
    react: runtime.api,
    'react/jsx-runtime': jsxRuntime,
    'react-router-dom': {
      Link: 'link',
      useSearchParams: () => [new URLSearchParams(query), () => {}],
    },
    'lucide-react': new Proxy({}, { get: () => 'icon' }),
    '@zhin.js/ui': {
      Button: 'button',
      Card: 'card',
      DropdownMenu: 'dropdown-menu',
      DropdownMenuContent: 'dropdown-menu-content',
      DropdownMenuItem: 'dropdown-menu-item',
      DropdownMenuSeparator: 'dropdown-menu-separator',
      DropdownMenuTrigger: 'dropdown-menu-trigger',
      PageHeader: 'page-header',
      PageShell: 'page-shell',
    },
    '../i18n': localeModule,
    '../hooks/useDeveloperMode': { useDeveloperMode: () => [developerMode, () => {}] },
    '../utils/useInboxCacheScope': { useInboxCacheScope: () => 'scope-1' },
    '../utils/inbox-cache': { isInboxCacheScopeActive: () => true },
    '../utils/auth': { apiFetch: async () => Response.json({ success: true, data: [{ id: 'host' }] }) },
    './clipboard-copy.mjs': { copyText: async () => true },
    '../console-routes.mjs': { CONSOLE_PATHS },
    '../components/StatusState': { StatusState: 'status-state' },
    '../components/PageTabs': { PageTabs: 'page-tabs' },
    './ai-hub-model.mjs': { aiHubViewParams, probeAgentAvailability, resolveAiHubView },
    './inference/OneScreenConfig': { OneScreenConfig: 'one-screen-config' },
    './ModelPolicySettings': { ModelPolicySettings: 'model-policy-settings' },
    './personal-models': { __esModule: true, default: 'personal-models' },
    './skills-assistant': { __esModule: true, default: 'skills-assistant' },
    './agent-workbench': { __esModule: true, default: 'agent-workbench' },
    './token-usage': { __esModule: true, default: 'token-usage' },
    './bot-replay': { __esModule: true, default: 'bot-replay' },
    './PackageAction': { PackageActionPanel: 'package-action-panel', usePackageAction: () => ({ busy: false, inFlight: false, operation: null, receipt: { state: { phase: 'idle' } } }) },
    '../utils/console-access.mjs': { hasConsolePermission: () => true },
    './workrooms': { __esModule: true, default: 'workrooms' },
    './ai-hub.css': {},
  }
  new Function('require', 'module', 'exports', code)(
    (name) => {
      assert.ok(name in deps, `unexpected ai-hub dep: ${name}`)
      return deps[name]
    },
    mod,
    mod.exports,
  )
  runtime.mount(() => ({ type: mod.exports.default, props: {} }))
  await runtime.settle()
  return runtime
}

test('ai-hub.tsx renders strictly 2 tabs (配置 / 用量) for normal users and adds developer tabs only in developerMode', async () => {
  const normal = await mountAiHubWithOptions({ developerMode: false })
  try {
    const all = nodes(normal.value)
    assert.equal(all.some((n) => n.type === 'aside'), false, 'secondary sidebar is removed')
    const tabs = all.find((n) => n.type === 'page-tabs')
    assert.ok(tabs)
    assert.deepEqual(tabs.props.items.map((t) => [t.id, t.label]), [
      ['config', '配置'],
      ['usage', '用量'],
    ])
    assert.equal(all.some((n) => n.type === 'one-screen-config'), true)
  } finally {
    normal.unmount()
  }

  const usageView = await mountAiHubWithOptions({ developerMode: false, query: 'section=usage' })
  try {
    const all = nodes(usageView.value)
    assert.equal(all.some((n) => n.type === 'token-usage' && n.props?.embedded === true), true)
  } finally {
    usageView.unmount()
  }

  const dev = await mountAiHubWithOptions({ developerMode: true })
  try {
    const all = nodes(dev.value)
    const tabs = all.find((n) => n.type === 'page-tabs')
    assert.deepEqual(tabs.props.items.map((t) => t.id), ['config', 'usage', 'replay', 'workrooms'])
  } finally {
    dev.unmount()
  }
})

test('OneScreenConfig renders 3 soft cards (正在使用 / 我的模型 / 群聊插话) with collapsible 更多用途 and zero sub-tabs', async () => {
  const runtime = pageRuntime()
  const jsxRuntime = {
    jsx: (type, props, key) => ({ type, props, key }),
    jsxs: (type, props, key) => ({ type, props, key }),
    Fragment: 'fragment',
  }
  const view = {
    rootId: '/host',
    ownerId: 'host',
    revision: 3,
    hostAdministrator: true,
    environmentReferences: 'console-owner',
    drivers: [
      {
        id: 'openai',
        owner: 'builtin/openai',
        contractVersion: '1',
        label: 'OpenAI',
        authentication: ['api-key'],
        modelContracts: [{ protocol: 'openai-compatible', kinds: ['language'] }],
      },
    ],
    services: {
      'svc-1': {
        id: 'svc-1',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        label: 'OpenAI',
        driver: { id: 'openai', owner: 'builtin/openai', contractVersion: '1' },
        options: {},
        models: {
          'gpt-4o-mini': { id: 'gpt-4o-mini', protocol: 'openai-compatible', kinds: ['language'], input: ['text'] },
        },
      },
    },
    accounts: {
      'acc-1': {
        id: 'acc-1',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        serviceId: 'svc-1',
        incarnation: 'inc-1',
        label: '主账号',
        authentication: { method: 'api-key' },
      },
    },
    profiles: {
      'p-1': {
        id: 'p-1',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        accountId: 'acc-1',
        model: 'gpt-4o-mini',
        parameters: {},
        label: 'OpenAI · gpt-4o-mini',
      },
    },
    statuses: {
      'acc-1': { status: 'ready', revision: 1 },
    },
    deployment: [],
    purposes: {
      defaults: { chat: 'p-1', summary: 'p-1' },
    },
  }
  const mgmt = {
    view,
    source: { view, connectionScope: 'conn', base: 'https://host.test' },
    owners: [{ id: 'host', label: 'Host', kind: 'host' }],
    ownerId: 'host',
    setOwnerId: () => {},
    busy: false,
    pending: null,
    canConfigure: true,
    error: '',
    active: () => true,
    load: async () => {},
    savePlan: async () => true,
    queryPending: async () => {},
    request: async () => ({ agentsAvailable: true, agents: [{ name: 'main' }], adaptersAvailable: false, adapters: [], endpoints: [], scenesAvailable: false, scenes: [], sceneHasMore: false }),
  }

  const src = await readFile(new URL('../console-ui/src/pages/inference/OneScreenConfig.tsx', import.meta.url), 'utf8')
  const code = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const mod = { exports: {} }
  const deps = {
    react: runtime.api,
    'react/jsx-runtime': jsxRuntime,
    'lucide-react': new Proxy({}, { get: () => 'icon' }),
    '@zhin.js/ui': {
      Alert: 'alert',
      AlertDescription: 'alert-description',
      Badge: 'badge',
      Button: 'button',
      Card: 'card',
      CardContent: 'card-content',
      CardDescription: 'card-description',
      CardHeader: 'card-header',
      CardTitle: 'card-title',
      Dialog: () => null,
      DialogContent: 'dialog-content',
      DialogDescription: 'dialog-description',
      DialogHeader: 'dialog-header',
      DialogTitle: 'dialog-title',
      DropdownMenu: 'dropdown-menu',
      DropdownMenuContent: 'dropdown-menu-content',
      DropdownMenuItem: 'dropdown-menu-item',
      DropdownMenuSeparator: 'dropdown-menu-separator',
      DropdownMenuTrigger: 'dropdown-menu-trigger',
      ErrorAlert: 'error-alert',
      SelectField: 'select-field',
      useConfirm: () => ({ confirm: async () => true, ConfirmDialog: null }),
    },
    '../../i18n': localeModule,
    '../../components/toast': { useToast: () => ({ success: () => {}, error: () => {} }) },
    '../../components/StatusState': { StatusState: 'status-state' },
    '../ambient-engagement': { __esModule: true, default: 'ambient-engagement' },
    './useInferenceManagement': { useInferenceManagement: () => mgmt },
    './QuickSetupCard': { QuickSetupCard: 'quick-setup-card' },
    './model.mjs': inferenceModel,
    './ambient-judge-model.mjs': ambientJudgeModel,
    './one-screen-model.mjs': { FOLLOW_CHAT_VALUE, UNSET_VALUE, modelCardStatus, summarizeMorePurposes },
  }
  new Function('require', 'module', 'exports', code)(
    (name) => {
      assert.ok(name in deps, `unexpected OneScreenConfig dep: ${name}`)
      return deps[name]
    },
    mod,
    mod.exports,
  )

  runtime.mount(() => ({
    type: mod.exports.OneScreenConfig,
    props: { connectionScope: 'conn', onOpenAdvanced: () => {} },
  }))
  await runtime.settle()

  try {
    const all = nodes(runtime.value)
    assert.ok(all.some((n) => n.props?.['data-ai-card'] === 'in-use'), 'renders Card 1 (正在使用)')
    assert.ok(all.some((n) => n.props?.['data-ai-card'] === 'my-models'), 'renders Card 2 (我的模型)')
    assert.ok(
      all.some((n) => n.type === 'ambient-engagement' && n.props?.embedded === true && n.props?.compact === true),
      'renders Card 3 (compact 群聊插话)',
    )
    const morePurposes = all.find((n) => n.props?.['data-more-purposes'] !== undefined)
    assert.ok(morePurposes, 'renders collapsible 更多用途 disclosure')
    const moreText = text(morePurposes)
    assert.match(moreText, /摘要模型/)
    assert.match(moreText, /识图模型/)
    assert.match(moreText, /生图模型/)
    assert.match(moreText, /群聊插话判断/)
    assert.match(moreText, /恢复默认/)
    assert.doesNotMatch(moreText, /技能选择|工具选择|记忆选择|工具审批建议/, 'hides internal auxiliary deciders')
    assert.equal(all.some((n) => n.type === 'tabs'), false, 'zero sub-tabs inside one-screen config')
  } finally {
    runtime.unmount()
  }
})
