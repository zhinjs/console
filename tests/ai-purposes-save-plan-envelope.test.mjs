import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { pageRuntime, nodes } from './helpers/inference-page-runtime.mjs'
import { saveButtonMock } from './helpers/save-button-mock.mjs'
import { localeModule } from './locale-fixture.mjs'
import { UNRESTRICTED_ACCESS } from '../console-ui/src/utils/console-access.mjs'
import * as inferenceModel from '../console-ui/src/pages/inference/model.mjs'
import * as ambientJudgeModel from '../console-ui/src/pages/inference/ambient-judge-model.mjs'
import * as oneScreenModel from '../console-ui/src/pages/inference/one-screen-model.mjs'

const jsxRuntime = {
  jsx: (type, props, key) => ({ type, props, key }),
  jsxs: (type, props, key) => ({ type, props, key }),
  Fragment: 'fragment',
}

function transpile(source, jsx = false) {
  return ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      ...(jsx ? { jsx: ts.JsxEmit.ReactJSX } : {}),
    },
  }).outputText
}

function makeView({ merged = true, purposes, modelAvailability = { unavailable: [], recentFallbacks: [] } } = {}) {
  return {
    rootId: '/host',
    ownerId: 'host',
    revision: 5,
    hostAdministrator: true,
    environmentReferences: 'console-owner',
    drivers: [
      {
        id: 'openai',
        owner: 'builtin/openai',
        contractVersion: '1',
        label: 'OpenAI',
        authentication: ['api-key'],
        modelContracts: [
          { protocol: 'openai-compatible', kinds: ['language'] },
          { protocol: 'openai-image', kinds: ['image'] },
        ],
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
          'gpt-4o': { id: 'gpt-4o', protocol: 'openai-compatible', kinds: ['language'], input: ['text', 'image'] },
          'gpt-4.1-mini': { id: 'gpt-4.1-mini', protocol: 'openai-compatible', kinds: ['language'], input: ['text'] },
          'gpt-image-1': { id: 'gpt-image-1', protocol: 'openai-image', kinds: ['image'], input: ['text'] },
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
        label: 'GPT-4o Mini',
      },
      'p-2': {
        id: 'p-2',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        accountId: 'acc-1',
        model: 'gpt-4o',
        parameters: {},
        label: 'GPT-4o',
      },
      'p-3': {
        id: 'p-3',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        accountId: 'acc-1',
        model: 'gpt-4.1-mini',
        parameters: {},
        label: 'GPT-4.1 Mini',
      },
      'p-img': {
        id: 'p-img',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        accountId: 'acc-1',
        model: 'gpt-image-1',
        parameters: {},
        label: 'GPT Image 1',
      },
    },
    statuses: {
      'acc-1': { status: 'ready', revision: 1 },
    },
    deployment: [],
    modelAvailability,
    purposes: purposes ?? {
      defaults: { chat: 'p-1' },
      ...(merged
        ? { ambient: { profile: 'p-1', fallbacks: ['p-2'], compare: 'p-3', mode: 'active', minConfidence: 0.55 } }
        : {}),
      agents: {},
    },
  }
}

/**
 * Mounts real `useInferenceManagement` with a mock `apiFetch` that records every `POST /plan`
 * request body exactly as sent over HTTP JSON.
 */
async function createRealManagementEnv({
  view,
  merged = true,
  agents = [{ name: 'main' }, { name: 'briefing', nickname: '早报' }],
} = {}) {
  const storage = new Map()
  globalThis.sessionStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  }

  let currentView = structuredClone(view)
  const planBodies = []

  const apiFetch = async (url, init = {}) => {
    const pathname = new URL(url, 'https://host.test').pathname
    const method = (init.method ?? 'GET').toUpperCase()
    if (pathname.endsWith('/owners') && method === 'GET') {
      return Response.json({ success: true, data: [{ id: 'host', label: 'Host', kind: 'host' }] })
    }
    if (pathname.endsWith('/inference') && method === 'GET') {
      return Response.json({ success: true, data: currentView })
    }
    if (pathname.endsWith('/targets') && method === 'GET') {
      return Response.json({
        success: true,
        data: {
          agentsAvailable: true,
          agents,
          adaptersAvailable: false,
          adapters: [],
          endpoints: [],
          scenesAvailable: false,
          scenes: [],
          sceneHasMore: false,
        },
      })
    }
    if (pathname.endsWith('/ambient-judge') && method === 'GET') {
      if (!merged) {
        return Response.json({ success: false, code: 'not-found' }, { status: 404 })
      }
      const policy = currentView.purposes?.ambient ?? {}
      const chain = [policy.profile, ...(policy.fallbacks ?? [])]
        .filter((id) => typeof id === 'string' && id.length > 0)
        .map((profile) => ({ profile, kind: 'language' }))
      return Response.json({
        success: true,
        data: {
          policy,
          source: currentView.purposes?.ambient ? 'stored' : 'default',
          chain,
        },
      })
    }
    if (pathname.endsWith('/probe') && method === 'POST') {
      return Response.json({ success: true, data: { status: 'ok', latencyMs: 120 } })
    }
    if (pathname.endsWith('/plan') && method === 'POST') {
      const body = JSON.parse(String(init.body ?? '{}'))
      planBodies.push(body)
      return Response.json({
        success: true,
        data: {
          prepared: { id: 'prep-1' },
          fingerprint: 'fp-1',
          baseRevision: currentView.revision,
          warnings: [],
        },
      })
    }
    if (pathname.endsWith('/apply') && method === 'POST') {
      currentView = { ...currentView, revision: currentView.revision + 1 }
      return Response.json({
        success: true,
        data: {
          status: 'committed',
          receipt: { graphRevision: currentView.revision },
        },
      })
    }
    throw new Error(`Unexpected apiFetch ${method} ${url}`)
  }

  const runtime = pageRuntime()
  const useInferenceSrc = await readFile(
    new URL('../console-ui/src/pages/inference/useInferenceManagement.ts', import.meta.url),
    'utf8',
  )
  const useInferenceMod = { exports: {} }
  const useInferenceDeps = {
    react: runtime.api,
    '../../i18n': localeModule,
    '../../utils/auth': { apiFetch, getApiBase: () => 'https://host.test' },
    '../../utils/inbox-cache': { isInboxCacheScopeActive: () => true },
    '../../hooks/use-console-access': { useConsoleAccess: () => UNRESTRICTED_ACCESS },
    './model.mjs': inferenceModel,
  }
  new Function('require', 'module', 'exports', transpile(useInferenceSrc))(
    (name) => {
      assert.ok(name in useInferenceDeps, `unexpected useInferenceManagement dep: ${name}`)
      return useInferenceDeps[name]
    },
    useInferenceMod,
    useInferenceMod.exports,
  )

  return {
    runtime,
    apiFetch,
    planBodies,
    useInferenceManagement: useInferenceMod.exports.useInferenceManagement,
    async flush() {
      for (let i = 0; i < 4; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        await runtime.settle()
      }
    },
    setView(next) {
      currentView = structuredClone(next)
    },
  }
}

async function mountOneScreen(env) {
  const src = await readFile(
    new URL('../console-ui/src/pages/inference/OneScreenConfig.tsx', import.meta.url),
    'utf8',
  )
  const mod = { exports: {} }
  const deps = {
    react: env.runtime.api,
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
      useConfirm: () => ({ confirm: async () => true, dialog: null, ConfirmDialog: null }),
    },
    '../../i18n': localeModule,
    '../../components/toast': { useToast: () => ({ success: () => {}, error: () => {} }) },
    '../../components/StatusState': { StatusState: 'status-state' },
    '../ambient-engagement': { __esModule: true, default: 'ambient-engagement' },
    './useInferenceManagement': { useInferenceManagement: env.useInferenceManagement },
    './QuickSetupCard': { QuickSetupCard: 'quick-setup-card' },
    './model.mjs': inferenceModel,
    './ambient-judge-model.mjs': ambientJudgeModel,
    './one-screen-model.mjs': oneScreenModel,
  }
  new Function('require', 'module', 'exports', transpile(src, true))(
    (name) => {
      assert.ok(name in deps, `unexpected OneScreenConfig dep: ${name}`)
      return deps[name]
    },
    mod,
    mod.exports,
  )
  env.runtime.mount(() => ({
    type: mod.exports.OneScreenConfig,
    props: { connectionScope: 'conn', onOpenAdvanced: () => {} },
  }))
  await env.flush()
}

function findSelectByAriaLabel(root, label) {
  const match = nodes(root).find((n) => n.type === 'select-field' && n.props?.['aria-label'] === label)
  assert.ok(match, `expected SelectField with aria-label="${label}"`)
  return match
}

test('OneScreenConfig wraps default chat model save in { version: 1, purposes } and preserves ADR 0066 ambient judge', async () => {
  const view = makeView({
    merged: true,
    purposes: {
      defaults: { chat: 'p-1', chatFallbacks: ['p-2', 'p-3'] },
      ambient: { profile: 'p-1', fallbacks: ['p-2'], compare: 'p-3', mode: 'active', minConfidence: 0.55 },
      agents: {},
    },
  })
  const env = await createRealManagementEnv({ view, merged: true })
  await mountOneScreen(env)

  try {
    const chatSelect = findSelectByAriaLabel(env.runtime.value, '默认聊天模型')
    chatSelect.props.onValueChange('p-2')
    await env.flush()

    assert.equal(env.planBodies.length, 1, 'sent one POST /plan request')
    const body = env.planBodies[0]
    assert.equal(body.plan?.version, 1, 'plan envelope must set version: 1')
    assert.ok(body.plan?.purposes && typeof body.plan.purposes === 'object', 'plan must wrap payload under plan.purposes')
    assert.deepEqual(body.plan.purposes.chat, { profile: 'p-2', fallbacks: ['p-3'] })
    assert.equal(
      Object.hasOwn(body.plan.purposes, 'ambient'),
      false,
      'editing default chat on an ADR 0066 Host must not emit ambient: null and wipe purposes.ambient',
    )
    assert.equal(body.bindings?.profiles?.['p-2'], 'p-2')

    // Also test "设为默认聊天" dropdown item in Card 2 (我的模型)
    const setDefaultItem = nodes(env.runtime.value).find(
      (n) => n.type === 'dropdown-menu-item' && n.props?.children === '设为默认聊天',
    )
    assert.ok(setDefaultItem, 'expected 设为默认聊天 dropdown item')
    setDefaultItem.props.onSelect()
    await env.flush()

    assert.equal(env.planBodies.length, 2)
    assert.equal(env.planBodies[1].plan?.version, 1)
    assert.ok(env.planBodies[1].plan?.purposes?.chat?.profile)
    assert.equal(Object.hasOwn(env.planBodies[1].plan.purposes, 'ambient'), false)
  } finally {
    env.runtime.unmount()
  }
})

test('OneScreenConfig wraps all 更多用途 saves (summary, vision/perception, image, fallbacks, ambient, sub-agent) in { version: 1, purposes }', async () => {
  const view = makeView({ merged: true })
  const env = await createRealManagementEnv({ view, merged: true })
  await mountOneScreen(env)

  try {
    // 1. 摘要模型 (summary)
    findSelectByAriaLabel(env.runtime.value, '摘要模型').props.onValueChange('p-2')
    await env.flush()
    let body = env.planBodies.at(-1)
    assert.equal(body.plan?.version, 1)
    assert.deepEqual(body.plan.purposes.summary, { profile: 'p-2' })
    assert.equal(Object.hasOwn(body.plan.purposes, 'ambient'), false)

    // 2. 识图模型 (perception / vision)
    findSelectByAriaLabel(env.runtime.value, '识图模型').props.onValueChange('p-2')
    await env.flush()
    body = env.planBodies.at(-1)
    assert.equal(body.plan?.version, 1)
    assert.deepEqual(body.plan.purposes.perception, { profile: 'p-2' })
    assert.equal(Object.hasOwn(body.plan.purposes, 'ambient'), false)

    // 3. 生图模型 (image)
    findSelectByAriaLabel(env.runtime.value, '生图模型').props.onValueChange('p-img')
    await env.flush()
    body = env.planBodies.at(-1)
    assert.equal(body.plan?.version, 1)
    assert.deepEqual(body.plan.purposes.image, { profile: 'p-img' })

    // 4. 备用模型 (chatFallbacks)
    findSelectByAriaLabel(env.runtime.value, '添加备用模型').props.onValueChange('p-2')
    await env.flush()
    body = env.planBodies.at(-1)
    assert.equal(body.plan?.version, 1)
    assert.deepEqual(body.plan.purposes.chat, { profile: 'p-1', fallbacks: ['p-2'] })

    // 5. 群聊插话判断 (ambient on ADR 0066 Host): selecting p-2 cleans p-2 from fallbacks; selecting p-3 clears conflicting compare
    findSelectByAriaLabel(env.runtime.value, '群聊插话判断').props.onValueChange('p-2')
    await env.flush()
    body = env.planBodies.at(-1)
    assert.equal(body.plan?.version, 1)
    assert.deepEqual(body.plan.purposes.ambient, {
      profile: 'p-2',
      compare: 'p-3',
      mode: 'active',
      minConfidence: 0.55,
    })

    // Resetting ambient to FOLLOW_CHAT_VALUE must remove both profile and fallbacks (Host rejects fallbacks without profile)
    findSelectByAriaLabel(env.runtime.value, '群聊插话判断').props.onValueChange(oneScreenModel.FOLLOW_CHAT_VALUE)
    await env.flush()
    body = env.planBodies.at(-1)
    assert.equal(body.plan?.version, 1)
    assert.deepEqual(body.plan.purposes.ambient, {
      compare: 'p-3',
      mode: 'active',
      minConfidence: 0.55,
    })
    assert.equal(Object.hasOwn(body.plan.purposes.ambient, 'profile'), false)
    assert.equal(Object.hasOwn(body.plan.purposes.ambient, 'fallbacks'), false)

    // 6. 子助手模型 (sub-agent)
    findSelectByAriaLabel(env.runtime.value, '早报 (briefing)').props.onValueChange('p-2')
    await env.flush()
    body = env.planBodies.at(-1)
    assert.equal(body.plan?.version, 1)
    assert.deepEqual(body.plan.purposes.agents, { briefing: { profile: 'p-2' } })
  } finally {
    env.runtime.unmount()
  }
})

test('OneScreenConfig on legacy pre-ADR-0066 Host wraps ambient save in { version: 1, purposes }', async () => {
  const view = makeView({
    merged: false,
    purposes: { defaults: { chat: 'p-1' }, agents: {} },
  })
  const env = await createRealManagementEnv({ view, merged: false })
  await mountOneScreen(env)

  try {
    findSelectByAriaLabel(env.runtime.value, '群聊插话判断').props.onValueChange('p-2')
    await env.runtime.settle()
    assert.equal(env.planBodies.length, 1)
    const body = env.planBodies[0]
    assert.equal(body.plan?.version, 1)
    assert.deepEqual(body.plan.purposes.ambient, { profile: 'p-2' })
  } finally {
    env.runtime.unmount()
  }
})

test('Purposes.tsx (AI → 高级管理 → 用途) sends { version: 1, purposes } envelope through useInferenceManagement', async () => {
  const view = makeView({ merged: true })
  const env = await createRealManagementEnv({ view, merged: true })

  const src = await readFile(
    new URL('../console-ui/src/pages/inference/Purposes.tsx', import.meta.url),
    'utf8',
  )
  const mod = { exports: {} }
  const deps = {
    react: env.runtime.api,
    'react/jsx-runtime': jsxRuntime,
    'lucide-react': new Proxy({}, { get: () => 'icon' }),
    '@zhin.js/console-ui': {
      Alert: 'alert',
      AlertDescription: 'alert-description',
      AlertTitle: 'alert-title',
      Button: 'button',
      Card: 'card',
      DropdownMenu: 'dropdown-menu',
      DropdownMenuContent: 'dropdown-menu-content',
      DropdownMenuItem: 'dropdown-menu-item',
      DropdownMenuTrigger: 'dropdown-menu-trigger',
      InlineCode: 'inline-code',
      Input: 'input',
      SaveButton: saveButtonMock,
      SearchableSelectField: 'searchable-select',
      SelectField: 'select-field',
      Switch: 'switch',
      useConfirm: () => ({ confirm: async () => true, dialog: null, ConfirmDialog: null }),
    },
    '../../i18n': localeModule,
    '../../hooks/use-console-access': { useConsoleAccess: () => UNRESTRICTED_ACCESS },
    '../../utils/console-access.mjs': { hasConsolePermission: () => true },
    '../../utils/useUnsavedChangesGuard': { useUnsavedChangesGuard: () => null },
    '../../components/SaveButton': {
      SaveButton: saveButtonMock,
      useSaveFeedback: () => ({ saved: false, markSaved: () => {}, clearSaved: () => {}, reset: () => {} }),
    },
    '../../utils/plugin-rpc': { pluginRpc: async () => ({}) },
    './SupportInfo': { supportLabel: () => '' },
    './useInferenceManagement': { useInferenceManagement: env.useInferenceManagement },
    './model.mjs': inferenceModel,
    './ambient-judge-model.mjs': ambientJudgeModel,
  }
  new Function('require', 'module', 'exports', transpile(src, true))(
    (name) => {
      assert.ok(name in deps, `unexpected Purposes dep: ${name}`)
      return deps[name]
    },
    mod,
    mod.exports,
  )

  function HostWrapper() {
    const management = env.useInferenceManagement('conn')
    return management.view ? jsxRuntime.jsx(mod.exports.Purposes, { management }) : null
  }
  env.runtime.mount(() => jsxRuntime.jsx(HostWrapper, {}))
  await env.flush()

  try {
    const summarySelect = nodes(env.runtime.value).find(
      (n) => n.type === 'searchable-select' && n.props?.['aria-label'] === '摘要',
    )
    assert.ok(summarySelect, 'expected 摘要 SearchableSelectField')
    summarySelect.props.onValueChange('p-2')
    await env.flush()

    const form = nodes(env.runtime.value).find((n) => n.type === 'form')
    assert.ok(form, 'expected Purposes form')
    await form.props.onSubmit({ preventDefault() {} })
    await env.flush()

    assert.equal(env.planBodies.length, 1, 'Purposes submit sent one POST /plan request')
    const body = env.planBodies[0]
    assert.equal(body.plan?.version, 1, 'Purposes plan envelope must set version: 1')
    assert.deepEqual(body.plan?.purposes?.chat, { profile: 'p-1' })
    assert.deepEqual(body.plan?.purposes?.summary, { profile: 'p-2' })
    assert.equal(Object.hasOwn(body.plan.purposes, 'ambient'), false)
    assert.equal(body.bindings?.profiles?.['p-2'], 'p-2')
  } finally {
    env.runtime.unmount()
  }
})

test('writeAmbientJudgePatch / writeAmbientJudgeMode send { version: 1, purposes: { ambient } } envelope', async () => {
  const view = makeView({ merged: true })
  const env = await createRealManagementEnv({ view, merged: true })

  const result = await ambientJudgeModel.writeAmbientJudgePatch(
    env.apiFetch,
    { mode: 'shadow', minConfidence: 0.75 },
    { expected: view.purposes.ambient, mutationId: 'mut-1' },
  )
  assert.equal(result.status, 'committed')
  assert.equal(env.planBodies.length, 1)
  const body = env.planBodies[0]
  assert.equal(body.plan?.version, 1)
  assert.deepEqual(body.plan?.purposes, {
    ambient: {
      profile: 'p-1',
      fallbacks: ['p-2'],
      compare: 'p-3',
      mode: 'shadow',
      minConfidence: 0.75,
    },
  })
})
