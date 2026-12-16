import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { pageRuntime, nodes } from './helpers/inference-page-runtime.mjs'
import { localeModule } from './locale-fixture.mjs'
import * as inferenceModel from '../console-ui/src/pages/inference/model.mjs'
import * as ambientJudgeModel from '../console-ui/src/pages/inference/ambient-judge-model.mjs'
import * as oneScreenModel from '../console-ui/src/pages/inference/one-screen-model.mjs'

function text(node) {
  return Array.isArray(node)
    ? node.map(text).join('')
    : node && typeof node === 'object'
      ? text(node.props?.children)
      : typeof node === 'string' || typeof node === 'number'
        ? String(node)
        : ''
}

function makeRichView() {
  return {
    rootId: '/host',
    ownerId: 'host',
    revision: 5,
    hostAdministrator: true,
    environmentReferences: 'console-owner',
    drivers: [
      {
        id: 'openai-compatible',
        owner: 'builtin/openai-compatible',
        contractVersion: '1',
        label: 'OpenAI 兼容',
        authentication: ['api-key'],
        modelContracts: [{ protocol: 'openai-compatible', kinds: ['language', 'image', 'decision'] }],
      },
      {
        id: 'anthropic',
        owner: 'builtin/anthropic',
        contractVersion: '1',
        label: 'Claude',
        authentication: ['api-key'],
        modelContracts: [{ protocol: 'anthropic', kinds: ['language'] }],
      },
      {
        id: 'google',
        owner: 'builtin/google',
        contractVersion: '1',
        label: 'Gemini',
        authentication: ['api-key'],
        modelContracts: [{ protocol: 'google', kinds: ['language', 'image'] }],
      },
    ],
    services: {
      'svc-cnb': {
        id: 'svc-cnb',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        label: 'CNB2API',
        driver: { id: 'openai-compatible', owner: 'builtin/openai-compatible', contractVersion: '1' },
        options: {},
        models: {
          'deepseek-v4-flash': { id: 'deepseek-v4-flash', protocol: 'openai-compatible', kinds: ['language'], input: ['text'] },
        },
      },
      'svc-claude': {
        id: 'svc-claude',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        label: '',
        driver: { id: 'anthropic', owner: 'builtin/anthropic', contractVersion: '1' },
        options: {},
        models: {
          'claude-haiku-5-5': { id: 'claude-haiku-5-5', protocol: 'anthropic', kinds: ['language'], input: ['text'] },
        },
      },
      'svc-gemini': {
        id: 'svc-gemini',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        label: 'Gemini',
        driver: { id: 'google', owner: 'builtin/google', contractVersion: '1' },
        options: {},
        models: {
          'gemini-3.5-flash-lite': { id: 'gemini-3.5-flash-lite', protocol: 'google', kinds: ['language'], input: ['text', 'image'] },
          'imagen-4': { id: 'imagen-4', protocol: 'google', kinds: ['image'], input: ['text'] },
        },
      },
    },
    accounts: {
      'acc-cnb': {
        id: 'acc-cnb',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        serviceId: 'svc-cnb',
        incarnation: 'inc-1',
        label: '我自己的',
        authentication: { method: 'api-key' },
      },
      'acc-claude': {
        id: 'acc-claude',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        serviceId: 'svc-claude',
        incarnation: 'inc-2',
        label: '个人 Key',
        authentication: { method: 'api-key' },
      },
      'acc-gemini-personal': {
        id: 'acc-gemini-personal',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        serviceId: 'svc-gemini',
        incarnation: 'inc-3',
        label: '个人号',
        authentication: { method: 'api-key' },
      },
      'acc-gemini-work': {
        id: 'acc-gemini-work',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        serviceId: 'svc-gemini',
        incarnation: 'inc-4',
        label: '团队号',
        authentication: { method: 'api-key' },
      },
    },
    profiles: {
      'p-cnb': {
        id: 'p-cnb',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        accountId: 'acc-cnb',
        model: 'deepseek-v4-flash',
        parameters: {},
        label: 'deepseek-v4-flash',
      },
      'p-claude': {
        id: 'p-claude',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        accountId: 'acc-claude',
        model: 'claude-haiku-5-5',
        parameters: {},
        label: '我自己的',
      },
      'p-gem-1': {
        id: 'p-gem-1',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        accountId: 'acc-gemini-personal',
        model: 'gemini-3.5-flash-lite',
        parameters: {},
      },
      'p-gem-2': {
        id: 'p-gem-2',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        accountId: 'acc-gemini-work',
        model: 'gemini-3.5-flash-lite',
        parameters: {},
      },
      'p-img': {
        id: 'p-img',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        accountId: 'acc-gemini-personal',
        model: 'imagen-4',
        parameters: {},
      },
    },
    statuses: {
      'acc-cnb': { status: 'ready', revision: 1 },
      'acc-claude': { status: 'ready', revision: 1 },
      'acc-gemini-personal': { status: 'ready', revision: 1 },
      'acc-gemini-work': { status: 'ready', revision: 1 },
    },
    deployment: [],
    modelAvailability: {},
    purposes: {
      defaults: {
        chat: 'p-cnb',
        chatFallbacks: ['p-claude'],
        summary: 'p-gem-1',
        image: 'p-img',
      },
      ambient: { profile: 'p-claude' },
      agents: { briefing: 'p-claude' },
    },
  }
}

test('profileSelectorLabels formats as 服务商 · 模型名, never shows bare account label, and disambiguates only on collision', () => {
  const view = makeRichView()
  const labels = oneScreenModel.profileSelectorLabels(view)

  assert.equal(labels['p-cnb'], 'CNB2API · deepseek-v4-flash', 'uses service label + model and omits single-account suffix')
  assert.equal(labels['p-claude'], 'Claude · claude-haiku-5-5', 'falls back to driver label when service.label is empty and never shows bare profile/account label 我自己的')
  assert.equal(labels['p-img'], 'Gemini · imagen-4', 'single-account image model omits account suffix')
  assert.equal(labels['p-gem-1'], 'Gemini · gemini-3.5-flash-lite (个人号)', 'appends account label on duplicate provider+model collision')
  assert.equal(labels['p-gem-2'], 'Gemini · gemini-3.5-flash-lite (团队号)', 'appends distinct account label on duplicate provider+model collision')
})

test('profileSelectorLabels handles edge cases: missing model, missing service, and same-account duplicate', () => {
  const view = {
    drivers: [],
    services: {
      s1: { id: 's1', label: 'DeepSeek', models: {} },
    },
    accounts: {
      a1: { id: 'a1', serviceId: 's1', label: '我自己的' },
      a2: { id: 'a2', serviceId: 'missing-svc', label: '账号2' },
    },
    profiles: {
      'p-dup-1': { id: 'p-dup-1', accountId: 'a1', model: 'deepseek-chat', label: '标准' },
      'p-dup-2': { id: 'p-dup-2', accountId: 'a1', model: 'deepseek-chat', label: '思考' },
      'p-no-svc': { id: 'p-no-svc', accountId: 'a2', model: 'orphan-model' },
      'p-no-model': { id: 'p-no-model', accountId: 'a1', model: '', label: '自定义标签' },
      'p-bare-id': { id: 'p-bare-id', accountId: 'a1', model: '' },
    },
  }

  const labels = inferenceModel.profileSelectorLabels(view)
  assert.equal(labels['p-dup-1'], 'DeepSeek · deepseek-chat', 'does not append account label when colliding profiles share the same account label')
  assert.equal(labels['p-dup-2'], 'DeepSeek · deepseek-chat', 'does not append account label when colliding profiles share the same account label')
  assert.equal(labels['p-no-svc'], 'orphan-model', 'falls back to bare modelName when service is missing')
  assert.equal(labels['p-no-model'], '自定义标签', 'falls back to profile.label when modelName is missing')
  assert.equal(labels['p-bare-id'], 'p-bare-id', 'falls back to profile.id when both modelName and profile.label are missing')
  assert.equal(inferenceModel.profileSelectorLabel(view, 'unknown-id', labels), 'unknown-id')
})

test('OneScreenConfig renders 服务商 · 模型名 across default chat, 更多用途 dropdowns, fallback chips, and compareChoices', async () => {
  const runtime = pageRuntime()
  const jsxRuntime = {
    jsx: (type, props, key) => ({ type, props, key }),
    jsxs: (type, props, key) => ({ type, props, key }),
    Fragment: 'fragment',
  }
  const view = makeRichView()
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
    request: async (path) => {
      if (path === '/targets') {
        return {
          agentsAvailable: true,
          agents: [{ name: 'main' }, { name: 'briefing', nickname: '早报' }],
          adaptersAvailable: false,
          adapters: [],
          endpoints: [],
          scenesAvailable: false,
          scenes: [],
          sceneHasMore: false,
        }
      }
      return { policy: { profile: 'p-claude' }, source: 'ambient' }
    },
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
    '@zhin.js/console-ui': {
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
    './one-screen-model.mjs': oneScreenModel,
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
    const selectByLabel = (ariaLabel) => all.find((n) => n.type === 'select-field' && n.props?.['aria-label'] === ariaLabel)

    const chatSelect = selectByLabel('默认聊天模型')
    assert.ok(chatSelect, 'renders 默认聊天模型 SelectField')
    assert.deepEqual(chatSelect.props.options, [
      { value: 'p-cnb', label: 'CNB2API · deepseek-v4-flash' },
      { value: 'p-claude', label: 'Claude · claude-haiku-5-5' },
      { value: 'p-gem-1', label: 'Gemini · gemini-3.5-flash-lite (个人号)' },
      { value: 'p-gem-2', label: 'Gemini · gemini-3.5-flash-lite (团队号)' },
    ])

    for (const slotLabel of ['摘要模型', '识图模型', '群聊插话判断', '早报 (briefing)']) {
      const sel = selectByLabel(slotLabel)
      assert.ok(sel, `renders ${slotLabel} SelectField`)
      assert.equal(sel.props.options[1].label, 'CNB2API · deepseek-v4-flash', `${slotLabel} uses 服务商 · 模型名`)
      assert.equal(
        sel.props.options.some((opt) => opt.label === '我自己的'),
        false,
        `${slotLabel} never displays bare account label 我自己的`,
      )
    }

    const imageSelect = selectByLabel('生图模型')
    assert.ok(imageSelect)
    assert.deepEqual(imageSelect.props.options, [
      { value: oneScreenModel.UNSET_VALUE, label: '未配置' },
      { value: 'p-img', label: 'Gemini · imagen-4' },
    ])

    const addFallbackSelect = selectByLabel('添加备用模型')
    assert.ok(addFallbackSelect)
    assert.deepEqual(addFallbackSelect.props.options, [
      { value: oneScreenModel.UNSET_VALUE, label: '+ 添加备用模型…' },
      { value: 'p-gem-1', label: 'Gemini · gemini-3.5-flash-lite (个人号)' },
      { value: 'p-gem-2', label: 'Gemini · gemini-3.5-flash-lite (团队号)' },
    ])

    const fallbackChip = all.find((n) => n.props?.className === 'console-aihub-fallback-chip')
    assert.ok(fallbackChip, 'renders fallback chip')
    assert.equal(text(fallbackChip), 'Claude · claude-haiku-5-5', 'fallback chip shows 服务商 · 模型名')

    const ambientComp = all.find((n) => n.type === 'ambient-engagement')
    assert.ok(ambientComp)
    assert.deepEqual(ambientComp.props.compareChoices, [
      { value: 'p-cnb', label: 'CNB2API · deepseek-v4-flash' },
      { value: 'p-claude', label: 'Claude · claude-haiku-5-5' },
      { value: 'p-gem-1', label: 'Gemini · gemini-3.5-flash-lite (个人号)' },
      { value: 'p-gem-2', label: 'Gemini · gemini-3.5-flash-lite (团队号)' },
    ])

    const purposeRowSelectWrap = all.find(
      (n) => typeof n.props?.className === 'string' && n.props.className.includes('sm:w-72') && n.props.className.includes('sm:min-w-[260px]'),
    )
    assert.ok(purposeRowSelectWrap, 'PurposeSlotRow select container uses wider sm:w-72 / sm:min-w-[260px] width')
  } finally {
    runtime.unmount()
  }
})
