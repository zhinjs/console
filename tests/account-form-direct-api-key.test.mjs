import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { pageRuntime, nodes } from './helpers/inference-page-runtime.mjs'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import * as model from '../console-ui/src/pages/inference/model.mjs'

const jsxRuntime = {
  Fragment: Symbol('Fragment'),
  jsx: (type, props, key) => ({ type, props: props ?? {}, key }),
  jsxs: (type, props, key) => ({ type, props: props ?? {}, key }),
}

const DEEPSEEK_DRIVER = {
  id: 'deepseek',
  owner: 'builtin/deepseek',
  contractVersion: '1',
  label: 'DeepSeek',
  authentication: ['api-key'],
  modelContracts: [{ protocol: 'openai-compatible', kinds: ['language'] }],
}

function makeView(overrides = {}) {
  return {
    rootId: '/host',
    ownerId: 'host',
    revision: 1,
    hostAdministrator: true,
    environmentReferences: 'console-owner',
    services: {
      'svc-deepseek': {
        id: 'svc-deepseek',
        rootId: '/host',
        ownerId: 'host',
        revision: 1,
        label: 'DeepSeek',
        driver: { id: 'deepseek', owner: 'builtin/deepseek', contractVersion: '1' },
        options: {},
        models: {},
      },
    },
    accounts: {},
    profiles: {},
    statuses: {},
    drivers: [DEEPSEEK_DRIVER],
    deployment: [],
    purposes: { defaults: {} },
    ...overrides,
  }
}

async function mountAccountForm({ view = makeView(), saveKeyResult = true, skipOnCommitted = false } = {}) {
  const runtime = pageRuntime()
  const code = ts.transpileModule(
    await readFile(new URL('../console-ui/src/pages/inference/Accounts.tsx', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } },
  ).outputText

  const deps = {
    react: runtime.api,
    'react/jsx-runtime': jsxRuntime,
    './model.mjs': model,
    '../../i18n': { useI18n: () => ({ locale: 'zh-CN', t: (message, values) => translate('zh-CN', message, values) }) },
    'lucide-react': new Proxy({}, { get: () => 'icon' }),
    '@zhin.js/ui': {
      Button: 'button',
      Input: 'input',
      SelectField: 'select',
      Dialog: 'dialog',
      DialogContent: 'dialog-content',
      DialogHeader: 'dialog-header',
      DialogTitle: 'dialog-title',
      DialogDescription: 'dialog-description',
      ErrorAlert: 'error',
      Card: 'card',
      useConfirm: () => ({ confirm: async () => true, ConfirmDialog: null }),
    },
    './SupportInfo': { SupportLabel: 'support-label', SupportNotice: 'support-notice', supportLabel: (label) => label },
    './SchemaFields': { SchemaFields: 'schema' },
    '../../components/toast': { useToast: () => ({ success: () => {} }) },
  }
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', code)(
    (name) => {
      assert.ok(name in deps, `missing mock dependency: ${name}`)
      return deps[name]
    },
    mod,
    mod.exports,
  )

  const planCalls = []
  const saveCalls = []
  const errors = []
  const savedNames = []
  let keyFailedCount = 0

  const initialSource = { view, base: 'https://console.invalid' }
  const state = {
    source: initialSource,
    busy: false,
  }

  const management = () => ({
    view: state.source.view,
    source: state.source,
    busy: state.busy,
    pending: null,
    error: errors[errors.length - 1] ?? '',
    canConfigure: true,
    setError: (msg) => errors.push(msg),
    savePlan: async (plan, options = {}) => {
      planCalls.push({ plan, options })
      const [plannedId, accountDraft] = Object.entries(plan.accounts)[0]
      // Like the Host: a new account is stored under an id of its own.
      const accountId = `accounts:${plannedId}`
      options.onBindings?.({ accounts: { [plannedId]: accountId } })
      const nextView = {
        ...state.source.view,
        revision: state.source.view.revision + 1,
        accounts: {
          ...state.source.view.accounts,
          [accountId]: {
            id: accountId,
            rootId: state.source.view.rootId,
            ownerId: state.source.view.ownerId,
            revision: 1,
            serviceId: accountDraft.service,
            incarnation: 'inc-1',
            label: accountDraft.label,
            authentication: accountDraft.auth,
          },
        },
        statuses: {
          ...state.source.view.statuses,
          [accountId]: { status: 'not-authorized', revision: 7 },
        },
      }
      const committed = { view: nextView, base: state.source.base }
      state.source = committed
      if (!skipOnCommitted) options.onCommitted?.(committed)
      return true
    },
    save: async (path, body, options = {}) => {
      saveCalls.push({ path, body, options })
      return saveKeyResult
    },
  })

  runtime.mount(() => ({
    type: mod.exports.AccountForm,
    props: {
      management: management(),
      source: initialSource,
      showNotice: false,
      onSaved: (name) => savedNames.push(name),
      onKeyFailed: () => { keyFailedCount += 1 },
    },
  }))
  await runtime.settle()

  function findInputs() {
    return nodes(runtime.value).filter((node) => node.type === 'input')
  }
  function findSelects() {
    return nodes(runtime.value).filter((node) => node.type === 'select')
  }
  function findForm() {
    return nodes(runtime.value).find((node) => node.type === 'form')
  }

  return {
    runtime,
    planCalls,
    saveCalls,
    errors,
    savedNames,
    get keyFailedCount() { return keyFailedCount },
    findInputs,
    findSelects,
    findForm,
    rerender: () => runtime.render(),
  }
}

test('AccountForm stores a direct API key via /key/prepare instead of putting it into auth.source', async () => {
  const form = await mountAccountForm()
  try {
    // Fill account label and pick existing DeepSeek service (single api-key auth method auto-selected).
    form.findInputs()[0].props.onChange({ target: { value: 'DeepSeek Direct' } })
    form.findSelects()[0].props.onValueChange('svc-deepseek')
    form.rerender()

    const keyInput = form.findInputs()[1]
    assert.equal(keyInput.props.type, 'password')
    assert.equal(keyInput.props.placeholder, '粘贴密钥，或填写 env://*_API_KEY')
    keyInput.props.onChange({ target: { value: '  sk-test-synthetic-key  ' } })
    form.rerender()

    await form.findForm().props.onSubmit({ preventDefault() {} })
    form.rerender()
    await form.runtime.settle()

    assert.equal(form.planCalls.length, 1)
    const [accountId, accountDraft] = Object.entries(form.planCalls[0].plan.accounts)[0]
    assert.deepEqual(accountDraft.auth, { method: 'api-key' })
    assert.equal('source' in accountDraft.auth, false)

    assert.equal(form.saveCalls.length, 1)
    assert.equal(form.saveCalls[0].path, '/key/prepare')
    assert.deepEqual(form.saveCalls[0].body, {
      accountId: `accounts:${accountId}`,
      expectedRevision: 7,
      key: 'sk-test-synthetic-key',
    })
    assert.equal(form.saveCalls[0].options.source.view.revision, 2)
    assert.deepEqual(form.savedNames, ['DeepSeek Direct'])
    assert.equal(form.keyFailedCount, 0)
    assert.deepEqual(form.errors, [])
  } finally {
    form.runtime.unmount()
  }
})

test('AccountForm keeps env://*_API_KEY in auth.source and does not call /key/prepare', async () => {
  const form = await mountAccountForm()
  try {
    form.findInputs()[0].props.onChange({ target: { value: 'DeepSeek Env' } })
    form.findSelects()[0].props.onValueChange('svc-deepseek')
    form.rerender()

    form.findInputs()[1].props.onChange({ target: { value: 'env://DEEPSEEK_API_KEY' } })
    form.rerender()

    // env:// reference is shown as plain text, not password-masked.
    assert.equal(form.findInputs()[1].props.type, 'text')

    await form.findForm().props.onSubmit({ preventDefault() {} })
    form.rerender()
    await form.runtime.settle()

    assert.equal(form.planCalls.length, 1)
    const [, accountDraft] = Object.entries(form.planCalls[0].plan.accounts)[0]
    assert.deepEqual(accountDraft.auth, { method: 'api-key', source: 'env://DEEPSEEK_API_KEY' })
    assert.equal(form.saveCalls.length, 0)
    assert.deepEqual(form.savedNames, ['DeepSeek Env'])
    assert.equal(form.keyFailedCount, 0)
  } finally {
    form.runtime.unmount()
  }
})

test('AccountForm surfaces a non-duplicating error and closes when /key/prepare fails after savePlan succeeds', async () => {
  const form = await mountAccountForm({ saveKeyResult: false })
  try {
    form.findInputs()[0].props.onChange({ target: { value: 'DeepSeek Partial' } })
    form.findSelects()[0].props.onValueChange('svc-deepseek')
    form.rerender()

    form.findInputs()[1].props.onChange({ target: { value: 'sk-test-synthetic-key' } })
    form.rerender()

    await form.findForm().props.onSubmit({ preventDefault() {} })
    form.rerender()
    await form.runtime.settle()

    assert.equal(form.planCalls.length, 1)
    assert.equal(form.saveCalls.length, 1)
    assert.equal(form.savedNames.length, 0)
    assert.equal(form.keyFailedCount, 1)
    assert.deepEqual(form.errors, ['账号已创建，但密钥写入失败，请在账号卡片点「设置密钥」重试。'])
  } finally {
    form.runtime.unmount()
  }
})

test('AccountForm allows non-admin Console users to paste a direct API key without env:// hint', async () => {
  const form = await mountAccountForm({
    view: makeView({ hostAdministrator: false, environmentReferences: 'none' }),
  })
  try {
    form.findInputs()[0].props.onChange({ target: { value: 'User Key' } })
    form.findSelects()[0].props.onValueChange('svc-deepseek')
    form.rerender()

    const keyInput = form.findInputs()[1]
    assert.equal(keyInput.props.type, 'password')
    assert.equal(keyInput.props.placeholder, '粘贴 API Key')
    keyInput.props.onChange({ target: { value: 'sk-test-synthetic-user-key' } })
    form.rerender()

    await form.findForm().props.onSubmit({ preventDefault() {} })
    form.rerender()
    await form.runtime.settle()

    assert.equal(form.planCalls.length, 1)
    const [accountId, accountDraft] = Object.entries(form.planCalls[0].plan.accounts)[0]
    assert.deepEqual(accountDraft.auth, { method: 'api-key' })
    assert.equal(form.saveCalls.length, 1)
    assert.deepEqual(form.saveCalls[0].body, {
      accountId: `accounts:${accountId}`,
      expectedRevision: 7,
      key: 'sk-test-synthetic-user-key',
    })
    assert.deepEqual(form.savedNames, ['User Key'])
  } finally {
    form.runtime.unmount()
  }
})
