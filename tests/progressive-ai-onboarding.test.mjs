import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { pageRuntime, nodes } from './helpers/inference-page-runtime.mjs'
import { localeModule } from './locale-fixture.mjs'
import * as model from '../console-ui/src/pages/inference/model.mjs'
import * as entry from '../console-ui/src/pages/inference/models-entry.mjs'
import * as ambientJudgeModel from '../console-ui/src/pages/inference/ambient-judge-model.mjs'
import { aiHubViewParams, classifyAgentAvailability, probeAgentAvailability, resolveAiHubView } from '../console-ui/src/pages/ai-hub-model.mjs'
import { ONBOARDING_FLOW_STEPS, nextOnboardingStep, freshOnboarding, markOnboardingStep } from '../console-ui/src/utils/console-auth-model.mjs'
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

const OPENAI_DRIVER = {
  id: 'openai',
  owner: 'builtin/openai',
  contractVersion: '1',
  label: 'OpenAI',
  authentication: ['api-key'],
  modelContracts: [{ protocol: 'openai-compatible', kinds: ['language'] }],
}

const DEEPSEEK_DRIVER = {
  id: 'deepseek',
  owner: 'builtin/deepseek',
  contractVersion: '1',
  label: 'DeepSeek',
  authentication: ['api-key'],
  modelContracts: [{ protocol: 'openai-compatible', kinds: ['language'] }],
}

const OAUTH_ONLY_DRIVER = {
  id: 'codex',
  owner: 'builtin/codex',
  contractVersion: '1',
  label: 'Codex',
  authentication: ['oauth'],
  modelContracts: [{ protocol: 'openai-responses', kinds: ['language'] }],
}

function emptyView(overrides = {}) {
  return {
    rootId: '/host',
    ownerId: 'host',
    revision: 1,
    hostAdministrator: true,
    environmentReferences: 'console-owner',
    services: {},
    accounts: {},
    profiles: {},
    statuses: {},
    drivers: [OPENAI_DRIVER, DEEPSEEK_DRIVER, OAUTH_ONLY_DRIVER],
    deployment: [],
    purposes: { defaults: {} },
    ...overrides,
  }
}

test('buildQuickSetupPlan builds atomic Service + Account + Profile + chat purpose plan and filters api-key drivers', () => {
  const view = emptyView()
  const eligible = model.quickSetupDrivers(view)
  assert.deepEqual(eligible.map(d => d.id), ['openai', 'deepseek'])
  assert.deepEqual(model.quickSetupRecommendedModels(view, OPENAI_DRIVER), ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'])

  let seq = 0
  const built = model.buildQuickSetupPlan({
    view,
    driverId: model.driverKey(OPENAI_DRIVER),
    apiKey: 'sk-test-1234',
    modelId: 'gpt-4o-mini',
    createId: (prefix) => `${prefix}-${++seq}`,
  })
  assert.equal(built.ok, true)
  assert.equal(built.needsKeyPrepare, true)
  assert.equal(built.reusedService, false)
  assert.equal(built.serviceId, 'service-1')
  assert.equal(built.accountId, 'account-2')
  assert.equal(built.profileId, 'profile-3')
  assert.deepEqual(built.plan, {
    version: 1,
    services: {
      'service-1': {
        driver: { id: 'openai', owner: 'builtin/openai', contractVersion: '1' },
        options: {},
        models: {
          'gpt-4o-mini': {
            id: 'gpt-4o-mini',
            protocol: 'openai-compatible',
            kinds: ['language'],
            input: ['text'],
          },
        },
        label: 'OpenAI',
      },
    },
    accounts: {
      'account-2': {
        service: 'service-1',
        label: 'OpenAI',
        auth: { method: 'api-key' },
      },
    },
    profiles: {
      'profile-3': {
        account: 'account-2',
        model: 'gpt-4o-mini',
        parameters: {},
        label: 'OpenAI · gpt-4o-mini',
      },
    },
    purposes: {
      chat: { profile: 'profile-3' },
    },
  })
})

test('buildQuickSetupPlan reuses matching default service and handles env://*_API_KEY references', () => {
  const existingService = {
    id: 'svc-openai-default',
    rootId: '/host',
    ownerId: 'host',
    revision: 2,
    label: 'OpenAI Official',
    driver: { id: 'openai', owner: 'builtin/openai', contractVersion: '1' },
    options: {},
    models: {
      'gpt-4.1-mini': { id: 'gpt-4.1-mini', protocol: 'openai-compatible', kinds: ['language'], input: ['text'] },
    },
  }
  const view = emptyView({ services: { [existingService.id]: existingService } })

  // Model already declared in existing service: no `services` write needed, env:// skips /key/prepare.
  const reused = model.buildQuickSetupPlan({
    view,
    driverId: 'openai',
    apiKey: 'env://OPENAI_API_KEY',
    modelId: 'gpt-4.1-mini',
    createId: (prefix) => `${prefix}-fixed`,
  })
  assert.equal(reused.ok, true)
  assert.equal(reused.reusedService, true)
  assert.equal(reused.serviceId, 'svc-openai-default')
  assert.equal(reused.needsKeyPrepare, false)
  assert.equal(Object.hasOwn(reused.plan, 'services'), false)
  assert.deepEqual(reused.plan.accounts['account-fixed'].auth, {
    method: 'api-key',
    source: 'env://OPENAI_API_KEY',
  })

  // Custom model on existing owned service: appends declaration to the reused service.
  const custom = model.buildQuickSetupPlan({
    view,
    driverId: 'openai',
    apiKey: 'sk-custom',
    modelId: 'my-relay-model',
    createId: (prefix) => `${prefix}-2`,
  })
  assert.equal(custom.ok, true)
  assert.equal(custom.reusedService, true)
  assert.equal(custom.serviceId, 'svc-openai-default')
  assert.ok(custom.plan.services['svc-openai-default'].models['gpt-4.1-mini'])
  assert.ok(custom.plan.services['svc-openai-default'].models['my-relay-model'])

  // env:// reference disallowed when environmentReferences is 'none'.
  const restricted = model.buildQuickSetupPlan({
    view: emptyView({ environmentReferences: 'none' }),
    driverId: 'openai',
    apiKey: 'env://OPENAI_API_KEY',
    modelId: 'gpt-4o-mini',
  })
  assert.deepEqual(restricted, { ok: false, code: 'environment-not-allowed' })
  assert.deepEqual(model.buildQuickSetupPlan({ view, driverId: 'openai', apiKey: '  ', modelId: 'gpt-4o-mini' }), { ok: false, code: 'key-required' })
  assert.deepEqual(model.buildQuickSetupPlan({ view, driverId: 'openai', apiKey: 'sk-1', modelId: '' }), { ok: false, code: 'model-required' })
})

const COMPATIBLE_DRIVER = {
  id: 'openai-compatible', owner: 'builtin/openai-compatible', contractVersion: '1', label: 'OpenAI compatible',
  authentication: ['api-key'], modelContracts: [{ protocol: 'openai-chat', kinds: ['language'] }],
  serviceSchema: { type: 'object', required: ['baseUrl'], properties: { baseUrl: { type: 'string' }, headers: { type: 'object' } } },
}

test('buildQuickSetupPlan asks for the address of an OpenAI compatible service and keeps relays apart', () => {
  assert.deepEqual(model.quickSetupRequiredOptions(COMPATIBLE_DRIVER), ['baseUrl'])
  assert.deepEqual(model.quickSetupRequiredOptions(OPENAI_DRIVER), [])
  assert.deepEqual(model.quickSetupRequiredOptions({ serviceSchema: { required: ['baseUrl'], properties: { baseUrl: { type: 'string', default: 'https://x' } } } }), [])

  const service = { id: 'svc-a', rootId: '/host', ownerId: 'host', revision: 1, label: 'A', driver: { id: 'openai-compatible', owner: 'builtin/openai-compatible', contractVersion: '1' }, options: { baseUrl: 'https://a.example/v1' }, models: {} }
  const view = emptyView({ drivers: [COMPATIBLE_DRIVER], services: { 'svc-a': service } })
  const build = (baseUrl, extra = {}) => model.buildQuickSetupPlan({ view, driverId: 'openai-compatible', apiKey: 'sk', modelId: 'm', options: { baseUrl }, createId: prefix => `${prefix}-new`, ...extra })
  assert.deepEqual(model.buildQuickSetupPlan({ view, driverId: 'openai-compatible', apiKey: 'sk', modelId: 'm' }), { ok: false, code: 'option-required', option: 'baseUrl' })
  assert.deepEqual(build('api.example.com/v1'), { ok: false, code: 'url-invalid', option: 'baseUrl' })

  const other = build(' https://b.example/v1/ ')
  assert.equal(other.reusedService, false)
  assert.deepEqual(other.plan.services['service-new'].options, { baseUrl: 'https://b.example/v1' })
  assert.equal(other.plan.services['service-new'].label, 'OpenAI compatible · b.example')
  const same = build('https://a.example/v1/')
  assert.equal(same.serviceId, 'svc-a')
  assert.deepEqual(same.plan.services['svc-a'].options, { baseUrl: 'https://a.example/v1' })
})

test('QuickSetupCard shows the address field and reads the configuration again before retrying a key', async () => {
  const plans = []
  const keys = []
  let loads = 0
  let committed
  const harness = await loadQuickSetupWorkspace({
    view: emptyView({ drivers: [COMPATIBLE_DRIVER] }),
    // The plan is committed, but the configuration could not be read back.
    savePlan: async (plan, options) => {
      plans.push(plan)
      const [planned] = Object.keys(plan.accounts)
      options.onBindings?.({ accounts: { [planned]: 'accounts:1' } })
      committed = emptyView({ revision: 2, drivers: [COMPATIBLE_DRIVER], accounts: { 'accounts:1': { id: 'accounts:1' } }, statuses: { 'accounts:1': { status: 'disconnected', revision: 3 } } })
      return true
    },
    save: async (path, body, options) => { keys.push({ path, body, revision: options.source.view.revision }); return true },
    load: () => { loads++; harness.setView(committed) },
  })
  try {
    const find = match => nodes(harness.runtime.value).find(n => match(n.props ?? {}))
    find(p => p['data-quick-setup-option'] === 'baseUrl').props.onChange({ target: { value: 'https://relay.example/v1' } })
    harness.runtime.render()
    find(p => p.type === 'password').props.onChange({ target: { value: 'sk-1' } })
    nodes(harness.runtime.value).filter(n => n.type === 'input').at(-1).props.onChange({ target: { value: 'relay-chat' } })
    harness.runtime.render()
    const submit = async () => { await nodes(harness.runtime.value).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} }); await harness.runtime.settle() }
    await submit()
    assert.deepEqual(Object.values(plans[0].services)[0].options, { baseUrl: 'https://relay.example/v1' })
    assert.equal(keys.length, 0)
    await submit()
    assert.equal(loads, 1)
    assert.equal(plans.length, 1)
    assert.deepEqual(keys, [{ path: '/key/prepare', body: { accountId: 'accounts:1', expectedRevision: 3, key: 'sk-1' }, revision: 2 }])
  } finally {
    harness.runtime.unmount()
  }
})

async function loadQuickSetupWorkspace({ view = emptyView(), savePlan, save, load } = {}) {
  const runtime = pageRuntime()
  const jsxRuntime = {
    jsx: (type, props, key) => ({ type, props, key }),
    jsxs: (type, props, key) => ({ type, props, key }),
    Fragment: 'fragment',
  }
  const toasts = []
  const uiMocks = {
    Alert: 'alert',
    AlertDescription: 'alert-description',
    AlertTitle: 'alert-title',
    Button: 'button',
    Card: 'card',
    Dialog: () => null,
    DialogContent: 'content',
    DialogDescription: 'description',
    DialogHeader: 'header',
    DialogTitle: 'title',
    ErrorAlert: 'error',
    Input: 'input',
    SelectField: 'select',
    Tabs: 'tabs',
    TabsContent: 'tab-content',
    TabsList: 'tabs-list',
    TabsTrigger: 'tab',
    Textarea: 'textarea',
    useConfirm: () => ({ confirm: async () => true, ConfirmDialog: null }),
  }
  const quickSetupSrc = await readFile(new URL('../console-ui/src/pages/inference/QuickSetupCard.tsx', import.meta.url), 'utf8')
  const quickSetupCode = ts.transpileModule(quickSetupSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const quickSetupMod = { exports: {} }
  const quickSetupDeps = {
    react: runtime.api,
    'react/jsx-runtime': jsxRuntime,
    'lucide-react': new Proxy({}, { get: () => 'icon' }),
    '@zhin.js/ui': uiMocks,
    '../../i18n': localeModule,
    '../../components/toast': { useToast: () => ({ success: (msg) => toasts.push(msg), error: () => {} }) },
    './model.mjs': model,
    './quick-setup.css': {},
  }
  new Function('require', 'module', 'exports', quickSetupCode)(
    (name) => {
      assert.ok(name in quickSetupDeps, `unexpected QuickSetupCard dep: ${name}`)
      return quickSetupDeps[name]
    },
    quickSetupMod,
    quickSetupMod.exports,
  )

  let currentView = view
  let currentSource = { view: currentView, connectionScope: 'conn', base: 'https://host.test' }
  const mgmt = {
    get view() { return currentView },
    get source() { return currentSource },
    owners: [{ id: 'host', label: 'Host', kind: 'host' }],
    ownerId: 'host',
    busy: false,
    pending: null,
    canConfigure: true,
    error: '',
    request: async () => ({}),
    active: () => true,
    setError: () => {},
    load: load ?? (() => {}),
    savePlan: savePlan ?? (async () => false),
    save: save ?? (async () => false),
  }

  const workspaceSrc = await readFile(new URL('../console-ui/src/pages/inference/Workspace.tsx', import.meta.url), 'utf8')
  const workspaceCode = ts.transpileModule(workspaceSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const workspaceMod = { exports: {} }
  const workspaceDeps = {
    react: runtime.api,
    'react/jsx-runtime': jsxRuntime,
    'react-router-dom': { useSearchParams: () => [new URLSearchParams(), () => {}] },
    'lucide-react': new Proxy({}, { get: () => 'icon' }),
    '../../i18n': localeModule,
    '@zhin.js/ui': uiMocks,
    '../../components/StatusState': { StatusState: 'status-state' },
    yaml: { parse: JSON.parse, stringify: JSON.stringify },
    './useInferenceManagement': { useInferenceManagement: () => mgmt },
    './models-entry.mjs': entry,
    './model.mjs': model,
    './ambient-judge-model.mjs': ambientJudgeModel,
    './QuickSetupCard': quickSetupMod.exports,
    './Services': { Services: 'services' },
    './Profiles': { Profiles: 'profiles' },
    './Accounts': { Accounts: 'accounts' },
    './Purposes': { Purposes: 'purposes' },
    './PersonalSessions': { PersonalSessions: 'sessions' },
  }
  new Function('require', 'module', 'exports', workspaceCode)(
    (name) => {
      assert.ok(name in workspaceDeps, `unexpected Workspace dep: ${name}`)
      return workspaceDeps[name]
    },
    workspaceMod,
    workspaceMod.exports,
  )

  runtime.mount(() => ({ type: workspaceMod.exports.InferenceWorkspace, props: { connectionScope: 'conn' } }))
  return {
    runtime,
    toasts,
    setView(nextView) {
      currentView = nextView
      currentSource = { view: nextView, connectionScope: 'conn', base: 'https://host.test' }
      runtime.render()
    },
  }
}

test('QuickSetupCard renders in InferenceWorkspace, chains savePlan -> /key/prepare, recovers from key failure, and supports escape hatch', async () => {
  const planCalls = []
  const keyCalls = []
  let failKeyOnce = true
  let harness

  harness = await loadQuickSetupWorkspace({
    savePlan: async (plan, options) => {
      planCalls.push(plan)
      const [plannedId] = Object.keys(plan.accounts)
      // Like the Host: a new account is stored under an id of its own.
      const accountId = `accounts:${plannedId}`
      options.onBindings?.({ accounts: { [plannedId]: accountId } })
      const [profileId] = Object.keys(plan.profiles)
      const committedView = {
        ...emptyView(),
        revision: 2,
        accounts: { [accountId]: { id: accountId, serviceId: plan.accounts[plannedId].service, label: 'OpenAI', authentication: { method: 'api-key' }, revision: 1, incarnation: 'inc-1', rootId: '/host', ownerId: 'host' } },
        profiles: { [profileId]: { id: profileId, accountId, model: plan.profiles[profileId].model, parameters: {}, label: plan.profiles[profileId].label, revision: 1, rootId: '/host', ownerId: 'host' } },
        statuses: { [accountId]: { status: 'disconnected', revision: 7 } },
        purposes: { defaults: { chat: profileId } },
      }
      harness.setView(committedView)
      options.onCommitted?.({ view: committedView, connectionScope: 'conn', base: 'https://host.test' })
      return true
    },
    save: async (path, body, options) => {
      keyCalls.push({ path, body, sourceRevision: options.source?.view?.revision })
      if (failKeyOnce) {
        failKeyOnce = false
        return false
      }
      return true
    },
  })

  try {
    // Initially shows QuickSetupCard instead of 4-tab view.
    assert.ok(nodes(harness.runtime.value).some(n => n.props?.['data-quick-setup-card'] !== undefined))
    assert.equal(nodes(harness.runtime.value).some(n => n.type === 'tabs'), false)

    // Fill API key and submit.
    const keyInput = nodes(harness.runtime.value).find(n => n.type === 'input' && n.props?.type === 'password')
    assert.ok(keyInput)
    keyInput.props.onChange({ target: { value: 'sk-live-secret' } })
    harness.runtime.render()

    const form = nodes(harness.runtime.value).find(n => n.type === 'form')
    await form.props.onSubmit({ preventDefault() {} })
    await harness.runtime.settle()

    assert.equal(planCalls.length, 1, 'atomic savePlan ran once')
    assert.equal(keyCalls.length, 1, '/key/prepare ran automatically on committed render')
    assert.equal(keyCalls[0].path, '/key/prepare')
    assert.equal(keyCalls[0].body.accountId, `accounts:${Object.keys(planCalls[0].accounts)[0]}`, 'the key goes to the id the Host stored')
    assert.equal(keyCalls[0].body.expectedRevision, 7, 'uses newly created account revision from committed.view')
    assert.equal(keyCalls[0].body.key, 'sk-live-secret')

    // Because key save failed, QuickSetupCard stays mounted with recovery banner (no duplicate savePlan).
    assert.ok(nodes(harness.runtime.value).some(n => n.props?.['data-quick-setup-recovery'] !== undefined))

    // Retry saving key: only /key/prepare is called, planCalls stays 1, then transitions to full 4-tab view!
    const retryForm = nodes(harness.runtime.value).find(n => n.type === 'form')
    await retryForm.props.onSubmit({ preventDefault() {} })
    await harness.runtime.settle()

    assert.equal(planCalls.length, 1, 'retry never duplicates Service/Account/Profile')
    assert.equal(keyCalls.length, 2, 'retry invokes /key/prepare again')
    assert.equal(keyCalls[1].body.accountId, keyCalls[0].body.accountId)
    assert.equal(harness.toasts.length, 1)
    assert.equal(nodes(harness.runtime.value).some(n => n.type === 'tabs'), true, 'switches to full view after completion')
  } finally {
    harness.runtime.unmount()
  }

  // Escape hatch switches directly to the 4-tab view.
  const escapeHarness = await loadQuickSetupWorkspace()
  try {
    const escapeBtn = nodes(escapeHarness.runtime.value).find(n => n.props?.['data-quick-setup-escape'] !== undefined)
    assert.ok(escapeBtn)
    escapeBtn.props.onClick()
    escapeHarness.runtime.render()
    assert.equal(nodes(escapeHarness.runtime.value).some(n => n.props?.['data-quick-setup-card'] !== undefined), false)
    assert.equal(nodes(escapeHarness.runtime.value).some(n => n.type === 'tabs'), true)
  } finally {
    escapeHarness.runtime.unmount()
  }
})

test('classifyAgentAvailability & probeAgentAvailability distinguish uninstalled agent from auth/network errors', async () => {
  assert.equal(classifyAgentAvailability({ status: 404, body: undefined }), 'not-installed')
  assert.equal(classifyAgentAvailability({ status: 404, body: { success: false, code: 'not-installed' } }), 'not-installed')
  assert.equal(classifyAgentAvailability({ status: 200, body: { success: true, data: { status: 'disabled', reason: 'agent-not-installed' } } }), 'not-installed')
  assert.equal(classifyAgentAvailability({ status: 503, body: { success: false, error: 'Agent Runtime 尚未就绪' } }), 'not-installed')
  assert.equal(classifyAgentAvailability({ status: 200, body: { success: true, data: [{ id: 'host' }] } }), 'installed')
  assert.equal(classifyAgentAvailability({ status: 403, body: { success: false, code: 'forbidden' } }), 'installed')
  assert.equal(classifyAgentAvailability({ status: 500, body: { success: false, error: 'boom' } }), 'installed')

  assert.equal(
    await probeAgentAvailability(async () => new Response('Not Found', { status: 404 })),
    'not-installed',
  )
  assert.equal(
    await probeAgentAvailability(async () => Response.json({ success: true, data: [{ id: 'host' }] })),
    'installed',
  )
  assert.equal(
    await probeAgentAvailability(async () => { throw new Error('offline') }),
    'installed',
  )
})

async function mountAiHub(probeResponse, { permissions = null, install = {} } = {}) {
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
    react: { ...runtime.api, useCallback: (fn) => fn },
    'react/jsx-runtime': jsxRuntime,
    'react-router-dom': {
      Link: 'link',
      useSearchParams: () => [new URLSearchParams(), () => {}],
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
    '../hooks/useDeveloperMode': { useDeveloperMode: () => [false, () => {}] },
    '../utils/useInboxCacheScope': { useInboxCacheScope: () => 'scope-1' },
    '../utils/inbox-cache': { isInboxCacheScopeActive: () => true },
    '../utils/auth': { apiFetch: async () => probeResponse() },
    './clipboard-copy.mjs': { copyText: async () => true },
    '../console-routes.mjs': { CONSOLE_PATHS },
    '../components/StatusState': { StatusState: 'status-state' },
    '../components/PageTabs': { PageTabs: 'page-tabs' },
    './ai-hub-model.mjs': { aiHubViewParams, probeAgentAvailability, resolveAiHubView },
    './inference/OneScreenConfig': { OneScreenConfig: 'one-screen-config' },
    './ModelPolicySettings': { ModelPolicySettings: 'model-policy-settings' },
    './personal-models': { default: 'personal-models' },
    './skills-assistant': { default: 'skills-assistant' },
    './agent-workbench': { default: 'agent-workbench' },
    './token-usage': { default: 'token-usage' },
    './bot-replay': { default: 'bot-replay' },
    './PackageAction': {
      PackageActionPanel: 'package-action-panel',
      usePackageAction: options => ({ busy: false, inFlight: false, operation: null, receipt: { state: { phase: 'idle' } }, prepare: async () => {}, reset() {}, ...(typeof install === 'function' ? install(options) : install) }),
    },
    '../utils/console-access.mjs': { hasConsolePermission: name => !permissions || permissions.includes(name) },
    './workrooms': { default: 'workrooms' },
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

test('ai-hub.tsx hides the 6-item sidebar rail and renders calm activation card when @zhin.js/agent is not installed', async () => {
  const prepared = []
  const notInstalled = await mountAiHub(() => new Response('Not Found', { status: 404 }), { install: { prepare: async (...args) => { prepared.push(args) } } })
  try {
    const all = nodes(notInstalled.value)
    assert.equal(all.some(n => n.type === 'aside'), false, 'inner sidebar rail is hidden')
    assert.equal(all.some(n => n.type === 'nav'), false, 'mobile nav rail is hidden')
    const activationCard = all.find(n => n.props?.['data-ai-hub-activation'] === 'agent-not-installed')
    assert.ok(activationCard, 'renders activation card')
    const cardText = text(activationCard)
    assert.match(cardText, /轻量 IM 模式/)
    assert.match(cardText, /按需开启 AI 智能体/)
    assert.match(cardText, /npx zhin setup --ai/)
    assert.doesNotMatch(cardText, /\bL[12]\b/, 'no internal tier labels in UI copy')
    all.find(n => n.props?.['data-ai-hub-install'] !== undefined).props.onClick()
    assert.deepEqual(prepared, [['install', { name: '@zhin.js/agent' }]], 'plans the install in place')
    assert.ok(all.some(n => n.type === 'package-action-panel'))
  } finally {
    notInstalled.unmount()
  }

  // A stopped instance (503) or a lost connection never counts as installed after an install attempt.
  const stopped = () => Response.json({ success: false, code: 'instance_unavailable' }, { status: 503 })
  for (const [phase, inFlight, reply, probed] of [
    ['submitting', true, stopped, 0],
    ['unknown', false, stopped, 0],
    ['unknown', false, () => Response.json({ success: true, data: [{ id: 'host' }] }), 0],
    ['failed', false, stopped, 1],
    ['failed', false, () => { throw new Error('offline') }, 1],
    ['failed', false, () => Response.json({ success: false, code: 'forbidden' }, { status: 403 }), 1],
  ]) {
    let reset = 0
    let probes = 0
    const running = await mountAiHub(() => (probes++, reply()), { install: { inFlight, busy: inFlight, operation: 'install', receipt: { state: { phase } }, reset() { reset++ } } })
    try {
      const all = nodes(running.value)
      assert.ok(all.some(n => n.props?.['data-ai-hub-activation'] !== undefined), `${phase}: the receipt stays on screen`)
      assert.ok(all.some(n => n.type === 'package-action-panel'))
      assert.equal(probes, probed, phase)
      assert.equal(reset, 0, `${phase}: the receipt is not cleared`)
    } finally {
      running.unmount()
    }
  }

  // Installed, but the instance is stopped or this role may not read AI: the hub shows that itself.
  const succeeded = await mountAiHub(stopped, { install: { operation: 'install', receipt: { state: { phase: 'succeeded' } } } })
  try {
    assert.ok(nodes(succeeded.value).some(n => n.type === 'one-screen-config'))
  } finally {
    succeeded.unmount()
  }

  // A check after a lost reply asks the agent itself.
  let confirm
  let answer = stopped
  const lost = await mountAiHub(() => answer(), { install: options => { confirm = options.confirmInstalled; return { operation: 'install', receipt: { state: { phase: 'unknown' } } } } })
  try {
    assert.equal(await confirm(), false)
    answer = () => Response.json({ success: true, data: [{ id: 'host' }] })
    assert.equal(await confirm(), true)
  } finally {
    lost.unmount()
  }

  // The probe waits for the end of the install, then opens the hub.
  const live = { inFlight: true, busy: true, operation: 'install', receipt: { state: { phase: 'submitting' } }, reset() { live.operation = null } }
  let liveProbes = 0
  const ending = await mountAiHub(() => (liveProbes++, Response.json({ success: true, data: [{ id: 'host' }] })), { install: () => live })
  try {
    assert.equal(liveProbes, 0)
    Object.assign(live, { inFlight: false, busy: false, receipt: { state: { phase: 'succeeded' } } })
    ending.render()
    await ending.settle()
    assert.equal(liveProbes, 1)
    assert.equal(live.operation, null, 'released')
    assert.ok(nodes(ending.value).some(n => n.type === 'one-screen-config'))
  } finally {
    ending.unmount()
  }

  const viewer = await mountAiHub(() => new Response('Not Found', { status: 404 }), { permissions: [] })
  try {
    const all = nodes(viewer.value)
    assert.equal(all.some(n => n.props?.['data-ai-hub-install'] !== undefined), false)
    assert.match(text(all.find(n => n.props?.['data-ai-hub-activation'])), /需要 plugin\.manage 权限/)
  } finally {
    viewer.unmount()
  }

  const installed = await mountAiHub(() => Response.json({ success: true, data: [{ id: 'host', label: 'Host', kind: 'host' }] }))
  try {
    const all = nodes(installed.value)
    assert.equal(all.some(n => n.type === 'aside'), false, 'no secondary sidebar rail in 2-tab layout')
    const tabsNode = all.find(n => n.type === 'page-tabs')
    assert.ok(tabsNode, 'PageTabs renders when agent is installed')
    assert.deepEqual(tabsNode.props.items.map(t => t.id), ['config', 'usage'])
    assert.equal(all.some(n => n.props?.['data-ai-hub-activation'] === 'agent-not-installed'), false)
    assert.equal(all.some(n => n.type === 'one-screen-config'), true)
  } finally {
    installed.unmount()
  }
})

test('onboarding renders 3-step progress card linking to /sandbox, /ai, and popular channels', async () => {
  assert.deepEqual(ONBOARDING_FLOW_STEPS, ['adapters', 'ai', 'finish'])
  const fresh = freshOnboarding()
  assert.equal(nextOnboardingStep(fresh), 'adapters')
  assert.equal(nextOnboardingStep(markOnboardingStep(fresh, 'adapters', 'done')), 'ai')
  assert.equal(nextOnboardingStep(markOnboardingStep(markOnboardingStep(fresh, 'adapters', 'done'), 'ai', 'skipped')), 'finish')

  const onboardingModel = await import('../console-ui/src/pages/onboarding/onboarding-model.mjs')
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
    'react-router-dom': { Link: 'link', useHref: to => `/base${to}`, useNavigate: () => () => {} },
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
    '../../utils/console-session.mjs': { currentOnboarding: () => fresh },
    '../../utils/onboarding-store': { markOnboarding: async () => ({ saved: 'host' }) },
    '../../utils/auth': { apiFetch: async () => new Response('{}', { status: 404 }) },
    '../../utils/console-rpc': { requestConsole: async () => [{ adapter: 'sandbox', status: 'online', connected: true }] },
    '../../contracts/zhin-console': { CONSOLE_REST: { INTROSPECTION: '/api/introspection' }, ENDPOINT_RPC: { LIST: 'endpoint.list' } },
    '../../console-routes.mjs': { CONSOLE_PATHS, adapterHref: id => `/scope/${id}` },
    '../../hooks/use-instance-recovery': { useInstanceRecovery: () => {} },
    './adapter-install': { AdapterInstallSection: 'adapter-install' },
    './onboarding-model.mjs': onboardingModel,
    './onboarding-reads.mjs': await import('../console-ui/src/pages/onboarding/onboarding-reads.mjs'),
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
    const stepItems = nodes(runtime.value).filter(n => n.type === 'li' && n.props?.['data-onboarding-step'])
    assert.equal(stepItems.length, 3)
    assert.match(text(stepItems[0]), /先聊一句试试/)
    assert.match(text(stepItems[1]), /接入 AI 模型/)
    assert.match(text(stepItems[2]), /连上你的聊天渠道/)
    assert.ok(nodes(runtime.value).some(n => n.type === 'link' && n.props?.to === CONSOLE_PATHS.sandbox))
    assert.ok(nodes(runtime.value).some(n => n.type === 'link' && n.props?.to === '/ai'))
  } finally {
    runtime.unmount()
  }
})
