import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { localeModule } from './locale-fixture.mjs'
import { pageRuntime, nodes } from './helpers/inference-page-runtime.mjs'
import * as model from '../console-ui/src/pages/inference/model.mjs'
import { translate } from '../console-ui/src/i18n/locale.mjs'

// inference-save-silent-success: on 「AI 与模型」 a confirmed save or delete on 模型 / 账号 / 服务 closed the
// dialog (or removed the row) without a word, while 用途 shows 「✓ 已保存」. Those dialogs close on success,
// so the confirmation is a success notice naming what was saved or deleted. Failures and unknown outcomes
// stay with useInferenceManagement's error alert: no notice then.
const baseView = {
  rootId: '/host', ownerId: 'host', revision: 1, hostAdministrator: true, deployment: [],
  profiles: { profile: { id: 'profile', accountId: 'account', model: 'native', label: 'Chat', parameters: {}, revision: 1 } },
  accounts: { account: { id: 'account', ownerId: 'host', serviceId: 'service', label: 'Key', authentication: { method: 'api-key' } } },
  services: { service: { id: 'service', ownerId: 'host', label: 'Gateway', driver: { id: 'driver', owner: 'root', contractVersion: '1' }, options: {}, models: { native: { id: 'native', protocol: 'chat', kinds: ['language'] } } } },
  statuses: { account: { status: 'ready', revision: 1 } },
  drivers: [{ id: 'driver', owner: 'root', contractVersion: '1', label: 'Driver', authentication: ['api-key'], modelContracts: [{ protocol: 'chat', kinds: ['language'] }] }],
}

async function fixture(page, committed, view = baseView, confirmed = true) {
  const runtime = pageRuntime(), plans = [], notices = []
  const source = { connectionScope: 'c', base: 'https://host.test', view }
  const management = { source, view, owners: [], ownerId: 'host', busy: false, pending: null, canConfigure: true, error: '', revisionEpoch: 1,
    request: async () => ({ inputSchema: {} }), active: () => true, setError: () => {},
    savePlan: async plan => { plans.push(plan); return committed }, save: async () => false, action: async () => undefined }
  const deps = {
    react: runtime.api,
    'react/jsx-runtime': { jsx: (type, p, key) => ({ type, props: p, key }), jsxs: (type, p, key) => ({ type, props: p, key }) },
    'lucide-react': new Proxy({}, { get: () => 'icon' }),
    '../../i18n': localeModule,
    '@zhin.js/console-ui': { Button: 'button', Input: 'input', SelectField: 'select', Card: 'card', Dialog: p => p.open ? { type: 'dialog', props: p } : null, DialogContent: 'content', DialogHeader: 'header', DialogTitle: 'title', DialogDescription: 'description', ErrorAlert: 'error', useConfirm: () => ({ ConfirmDialog: null, confirm: async () => confirmed }) },
    '../../components/StatusState': { StatusState: 'status-state' },
    '../../components/toast': { useToast: () => ({ success: (description) => notices.push(description) }) },
    './SupportInfo': { SupportLabel: 'support-label', SupportNotice: 'support-notice', supportLabel: label => label },
    './ModelCapabilities': { ModelCapabilities: 'capabilities' }, './SchemaFields': { SchemaFields: 'schema' }, './model.mjs': model,
  }
  const code = ts.transpileModule(await readFile(new URL(`../console-ui/src/pages/inference/${page}.tsx`, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(name => { assert.ok(name in deps, name); return deps[name] }, module, module.exports)
  runtime.mount(() => ({ type: module.exports[page], props: { management, onCreateAccount: () => {} } }))
  await runtime.settle()
  const all = () => nodes(runtime.value)
  return { runtime, plans, notices,
    button: label => all().find(node => node.type === 'button' && (node.props['aria-label'] === label
      || [node.props.children].flat(Infinity).filter(value => typeof value === 'string').join('') === label)),
    dialog: () => all().find(node => node.type === 'dialog'),
    form: () => all().find(node => node.type === 'form'),
  }
}

// Accounts labels its edit button 「编辑」 alone, Services says 「编辑服务 …」 / 「删除服务 …」.
const cases = [
  { page: 'Profiles', name: 'Chat', remove: 'profiles', edit: '编辑 Chat', del: '删除 Chat' },
  // An account still used by a model is not deleted (the page asks to adjust the model first).
  { page: 'Accounts', name: 'Key', remove: 'accounts', edit: '编辑', del: '删除 Key', view: { ...baseView, profiles: {} } },
  { page: 'Services', name: 'Gateway', remove: 'services', edit: '编辑服务 Gateway', del: '删除服务 Gateway' },
]

for (const { page, name, edit } of cases)
  test(`${page}: a confirmed save closes the dialog and says 已保存 with the name`, async () => {
    const f = await fixture(page, true)
    f.button(edit).props.onClick(); await f.runtime.settle()
    assert.ok(f.dialog(), 'the edit dialog is open')
    await f.form().props.onSubmit({ preventDefault() {} }); await f.runtime.settle()
    assert.equal(f.plans.length, 1)
    assert.equal(f.dialog(), undefined, 'the dialog closed')
    assert.deepEqual(f.notices, [`已保存 ${name}`])
  })

for (const { page, edit } of cases)
  test(`${page}: a save that did not commit keeps the dialog open and shows no notice`, async () => {
    const f = await fixture(page, false)
    f.button(edit).props.onClick(); await f.runtime.settle()
    await f.form().props.onSubmit({ preventDefault() {} }); await f.runtime.settle()
    assert.equal(f.plans.length, 1)
    assert.ok(f.dialog(), 'the dialog stays open for the error')
    assert.deepEqual(f.notices, [])
  })

for (const { page, name, remove, del, view } of cases) {
  test(`${page}: a confirmed delete says 已删除 with the name`, async () => {
    const f = await fixture(page, true, view)
    await f.button(del).props.onClick(); await f.runtime.settle()
    assert.deepEqual(f.plans.map(plan => Object.keys(plan.remove)), [[remove]])
    assert.deepEqual(f.notices, [`已删除 ${name}`])
  })
  test(`${page}: a delete that did not commit shows no notice`, async () => {
    const f = await fixture(page, false, view)
    await f.button(del).props.onClick(); await f.runtime.settle()
    assert.equal(f.plans.length, 1)
    assert.deepEqual(f.notices, [])
  })
  test(`${page}: cancelling the delete confirmation writes nothing and shows no notice`, async () => {
    const f = await fixture(page, true, view, false)
    await f.button(del).props.onClick(); await f.runtime.settle()
    assert.deepEqual(f.plans, [])
    assert.deepEqual(f.notices, [])
  })
}

test('both notices have English entries', () => {
  assert.equal(translate('en', '已保存 {0}', ['Chat']), 'Saved Chat')
  assert.equal(translate('en', '已删除 {0}', ['Chat']), 'Deleted Chat')
})
