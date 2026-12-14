import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { UNRESTRICTED_ACCESS } from '../console-ui/src/utils/console-access.mjs'
import { localeModule } from './locale-fixture.mjs'
import { pageRuntime, nodes } from './helpers/inference-page-runtime.mjs'
import * as model from '../console-ui/src/pages/inference/model.mjs'

const baseView = {
  rootId: '/host',
  ownerId: 'host',
  revision: 1,
  hostAdministrator: true,
  environmentReferences: 'console-owner',
  deployment: [],
  profiles: {
    p1: { id: 'p1', accountId: 'acc-used', model: 'deepseek-chat', label: 'DeepSeek Chat', parameters: {}, revision: 1 },
  },
  accounts: {
    'acc-used': {
      id: 'acc-used',
      ownerId: 'host',
      serviceId: 'svc-1',
      label: 'Used Account',
      authentication: { method: 'api-key' },
    },
    'acc-free': {
      id: 'acc-free',
      ownerId: 'host',
      serviceId: 'svc-1',
      label: 'Free Account',
      authentication: { method: 'api-key', source: 'env://FREE_API_KEY' },
    },
  },
  services: {
    'svc-1': {
      id: 'svc-1',
      ownerId: 'host',
      label: 'DeepSeek',
      driver: { id: 'driver', owner: 'root', contractVersion: '1' },
      options: {},
      models: { 'deepseek-chat': { id: 'deepseek-chat', protocol: 'chat', kinds: ['language'] } },
    },
  },
  statuses: {
    'acc-used': { status: 'ready', revision: 1 },
    'acc-free': { status: 'ready', revision: 1 },
  },
  drivers: [
    {
      id: 'driver',
      owner: 'root',
      contractVersion: '1',
      label: 'Driver',
      authentication: ['api-key'],
      modelContracts: [{ protocol: 'chat', kinds: ['language'] }],
    },
  ],
}

async function mountPage(page, {
  view = baseView,
  confirmed = true,
  savePlanResult = true,
  savePlanError = '',
  actionError = '',
} = {}) {
  const runtime = pageRuntime()
  const plans = []
  const actions = []
  const confirmCalls = []
  const pageErrors = []
  const toastSuccesses = []
  const toastErrors = []
  const source = { connectionScope: 'c', base: 'https://host.test', view }
  const management = {
    source,
    view,
    owners: [],
    ownerId: 'host',
    busy: false,
    pending: null,
    canConfigure: true,
    error: '',
    revisionEpoch: 1,
    request: async () => ({ inputSchema: {} }),
    active: () => true,
    setError: (message) => pageErrors.push(message),
    savePlan: async (plan, options = {}) => {
      plans.push({ plan, options })
      if (!savePlanResult) {
        if (savePlanError) {
          pageErrors.push(savePlanError)
          options.onError?.(savePlanError)
        }
        return false
      }
      return true
    },
    save: async () => false,
    action: async (path, body, describe, onError) => {
      actions.push({ path, body, describe, onError })
      if (actionError) {
        pageErrors.push(actionError)
        onError?.(actionError)
        return undefined
      }
      return { result: { status: 'ok' } }
    },
  }
  const deps = {
    react: runtime.api,
    'react/jsx-runtime': {
      Fragment: Symbol('Fragment'),
      jsx: (type, p, key) => ({ type, props: p, key }),
      jsxs: (type, p, key) => ({ type, props: p, key }),
    },
    'lucide-react': new Proxy({}, { get: () => 'icon' }),
    '../../i18n': localeModule,
    '@zhin.js/console-ui': {
      Button: 'button',
      Input: 'input',
      SelectField: 'select',
      Card: 'card',
      Dialog: (p) => (p.open ? { type: 'dialog', props: p } : null),
      DialogContent: 'content',
      DialogHeader: 'header',
      DialogTitle: 'title',
      DialogDescription: 'description',
      ErrorAlert: 'error',
      useConfirm: () => ({
        ConfirmDialog: null,
        confirm: async (opts) => {
          confirmCalls.push(opts)
          return confirmed
        },
      }),
    },
    '../../components/StatusState': { StatusState: 'status-state' },
    '../../components/toast': {
      useToast: () => ({
        success: (description) => toastSuccesses.push(description),
        error: (description) => toastErrors.push(description),
      }),
    },
    './SupportInfo': {
      SupportLabel: 'support-label',
      SupportNotice: 'support-notice',
      supportLabel: (label) => label,
    },
    './ModelCapabilities': { ModelCapabilities: 'capabilities' },
    './SchemaFields': { SchemaFields: 'schema' },
    './model.mjs': model,
  }
  const code = ts.transpileModule(
    await readFile(new URL(`../console-ui/src/pages/inference/${page}.tsx`, import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } },
  ).outputText
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', code)(
    (name) => {
      assert.ok(name in deps, `missing mock dependency: ${name}`)
      return deps[name]
    },
    mod,
    mod.exports,
  )
  runtime.mount(() => ({ type: mod.exports[page], props: { management, onCreateAccount: () => {} } }))
  await runtime.settle()
  const all = () => nodes(runtime.value)
  return {
    runtime,
    plans,
    actions,
    confirmCalls,
    pageErrors,
    toastSuccesses,
    toastErrors,
    button: (label) =>
      all().find(
        (node) =>
          node.type === 'button'
          && (node.props['aria-label'] === label
            || [node.props.children].flat(Infinity).filter((v) => typeof v === 'string').join('') === label),
      ),
    buttons: (label) =>
      all().filter(
        (node) =>
          node.type === 'button'
          && (node.props['aria-label'] === label
            || [node.props.children].flat(Infinity).filter((v) => typeof v === 'string').join('') === label),
      ),
  }
}

test('Accounts: clicking Delete on an account with linked models shows toast.error and does not confirm or savePlan', async () => {
  const f = await mountPage('Accounts')
  try {
    await f.button('删除 Used Account').props.onClick()
    await f.runtime.settle()
    const expected = '请先在模型中删除或调整该账号关联的模型，再删除账号。'
    assert.deepEqual(f.pageErrors, [expected])
    assert.deepEqual(f.toastErrors, [expected])
    assert.deepEqual(f.confirmCalls, [])
    assert.deepEqual(f.plans, [])
    assert.deepEqual(f.toastSuccesses, [])
  } finally {
    f.runtime.unmount()
  }
})

test('Accounts: clicking Delete on an unlinked account opens confirm, calls savePlan, and shows toast.success', async () => {
  const f = await mountPage('Accounts')
  try {
    await f.button('删除 Free Account').props.onClick()
    await f.runtime.settle()
    assert.equal(f.confirmCalls.length, 1)
    assert.equal(f.confirmCalls[0].title, '删除 Free Account？')
    assert.equal(f.plans.length, 1)
    assert.deepEqual(f.plans[0].plan, { version: 1, remove: { accounts: ['acc-free'] } })
    assert.equal(typeof f.plans[0].options.onError, 'function')
    assert.deepEqual(f.toastSuccesses, ['已删除 Free Account'])
    assert.deepEqual(f.toastErrors, [])
  } finally {
    f.runtime.unmount()
  }
})

test('Accounts: failed account deletion surfaces toast.error in the viewport', async () => {
  const f = await mountPage('Accounts', {
    savePlanResult: false,
    savePlanError: '配置刚被修改过，请重新读取后再保存。',
  })
  try {
    await f.button('删除 Free Account').props.onClick()
    await f.runtime.settle()
    assert.equal(f.plans.length, 1)
    assert.deepEqual(f.toastErrors, ['配置刚被修改过，请重新读取后再保存。'])
    assert.deepEqual(f.toastSuccesses, [])
  } finally {
    f.runtime.unmount()
  }
})

test('Accounts: testing connection on an account without models shows toast.error', async () => {
  const f = await mountPage('Accounts')
  try {
    // Open the credential dialog on acc-free (env:// account with no models) and click 测试连接 inside it.
    const keyButtons = f.buttons('设置密钥')
    assert.equal(keyButtons.length, 2)
    keyButtons[1].props.onClick()
    await f.runtime.settle()

    const testButtons = f.buttons('测试连接')
    // Last 测试连接 button is inside the env:// credential dialog for acc-free.
    await testButtons[testButtons.length - 1].props.onClick()
    await f.runtime.settle()

    const expected = '该账号还没有模型配置，无法测试连接。'
    assert.deepEqual(f.pageErrors, [expected])
    assert.deepEqual(f.toastErrors, [expected])
    assert.deepEqual(f.actions, [])
  } finally {
    f.runtime.unmount()
  }
})

test('Accounts: failed disconnect action surfaces toast.error', async () => {
  const f = await mountPage('Accounts', { actionError: '操作未完成，请稍后重新读取。' })
  try {
    await f.buttons('断开')[0].props.onClick()
    await f.runtime.settle()
    assert.equal(f.actions.length, 1)
    assert.equal(f.actions[0].path, '/disconnect')
    assert.deepEqual(f.toastErrors, ['操作未完成，请稍后重新读取。'])
  } finally {
    f.runtime.unmount()
  }
})

test('Services: failed service deletion surfaces toast.error in the viewport', async () => {
  const f = await mountPage('Services', {
    savePlanResult: false,
    savePlanError: '仍被账号引用的服务无法删除。',
  })
  try {
    await f.button('删除服务 DeepSeek').props.onClick()
    await f.runtime.settle()
    assert.equal(f.plans.length, 1)
    assert.deepEqual(f.plans[0].plan, { version: 1, remove: { services: ['svc-1'] } })
    assert.deepEqual(f.toastErrors, ['仍被账号引用的服务无法删除。'])
    assert.deepEqual(f.toastSuccesses, [])
  } finally {
    f.runtime.unmount()
  }
})

test('Profiles: failed profile deletion surfaces toast.error in the viewport', async () => {
  const f = await mountPage('Profiles', {
    savePlanResult: false,
    savePlanError: '该模型仍被用途引用，无法删除。',
  })
  try {
    await f.button('删除 DeepSeek Chat').props.onClick()
    await f.runtime.settle()
    assert.equal(f.plans.length, 1)
    assert.deepEqual(f.plans[0].plan, { version: 1, remove: { profiles: ['p1'] } })
    assert.deepEqual(f.toastErrors, ['该模型仍被用途引用，无法删除。'])
    assert.deepEqual(f.toastSuccesses, [])
  } finally {
    f.runtime.unmount()
  }
})

test('useInferenceManagement: savePlan and action invoke onError on failure and stale source', async () => {
  const hookSource = await readFile(
    new URL('../console-ui/src/pages/inference/useInferenceManagement.ts', import.meta.url),
    'utf8',
  )
  const runtime = pageRuntime()
  const storage = new Map()
  globalThis.sessionStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  }
  const calls = []
  const fetchMock = (url, init) =>
    new Promise((resolve, reject) => calls.push({ url, init, resolve, reject, answered: false }))
  const mocks = {
    react: runtime.api,
    '../../i18n': localeModule,
    '../../utils/auth': { apiFetch: fetchMock, getApiBase: () => 'https://host.test/base' },
    '../../utils/inbox-cache': { isInboxCacheScopeActive: () => true },
    '../../hooks/use-console-access': { useConsoleAccess: () => UNRESTRICTED_ACCESS },
    './model.mjs': model,
  }
  const output = ts.transpileModule(hookSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', output)(
    (name) => {
      assert.ok(name in mocks, `unexpected dep ${name}`)
      return mocks[name]
    },
    mod,
    mod.exports,
  )
  let latest
  function Harness() {
    latest = mod.exports.useInferenceManagement('scope-a')
    return null
  }
  runtime.mount(() => ({ type: Harness, props: {} }))
  const answer = (path, data, status = 200) => {
    const call = calls.find((c) => !c.answered && new URL(c.url, 'https://fixture').pathname.endsWith(path))
    assert.ok(call, `missing ${path}`)
    call.answered = true
    call.resolve(Response.json(status === 200 ? { success: true, data } : { success: false, code: data }, { status }))
  }
  try {
    answer('/owners', [{ id: 'host', label: 'Host' }])
    await runtime.settle()
    answer('/agent/inference', baseView)
    await runtime.settle()

    // 1. Failed savePlan invokes onError with the localized message.
    const saveErrors = []
    const savePromise = latest.savePlan(
      { version: 1, remove: { accounts: ['acc-free'] } },
      { source: latest.source, onError: (msg) => saveErrors.push(msg) },
    )
    await runtime.settle()
    answer('/plan', 'conflict', 409)
    const saved = await savePromise
    await runtime.settle()
    assert.equal(saved, false)
    assert.equal(saveErrors.length, 1)
    assert.equal(saveErrors[0], latest.error)

    // 2. Stale source invokes onError immediately without sending a request.
    const staleErrors = []
    const staleSaved = await latest.savePlan(
      { version: 1, remove: { accounts: ['acc-free'] } },
      { source: { ...latest.source, base: 'https://other.test/base' }, onError: (msg) => staleErrors.push(msg) },
    )
    await runtime.settle()
    assert.equal(staleSaved, false)
    assert.equal(staleErrors.length, 1)
    assert.equal(staleErrors[0], latest.error)

    // 3. Failed action invokes onError with the localized message.
    const actionErrors = []
    const actionPromise = latest.action('/disconnect', { accountId: 'acc-free' }, undefined, (msg) =>
      actionErrors.push(msg),
    )
    await runtime.settle()
    answer('/disconnect', 'unavailable', 503)
    const actionResult = await actionPromise
    await runtime.settle()
    assert.equal(actionResult, undefined)
    assert.equal(actionErrors.length, 1)
    assert.equal(actionErrors[0], latest.error)
  } finally {
    runtime.unmount()
  }
})
