import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

/**
 * `/scope/<adapter>?tab=settings&edit=<account>` crashed the page (React #185, too many updates): the SDK
 * returns a new account object on every render, and the router drops the parameter in a transition, which
 * waits for the urgent re-renders that `edit()` causes. The effect then ran `edit()` again on each of them.
 */
const source = await readFile(new URL('../console-ui/src/pages/scope/adapter-page.tsx', import.meta.url), 'utf8')
const UPDATE_LIMIT = 50

/** Runs `ConnectionManagement` with React's order: urgent updates (`edit()`) first, then the router's transition. */
function mountConnectionManagement(search) {
  const state = { params: new URLSearchParams(search), pending: undefined, dirty: false, edits: [], accounts: 'ready', disabled: false }
  const slots = []
  let cursor = 0
  let effects = []
  const react = {
    useRef: initial => slots[cursor++] ??= { current: initial },
    useId: () => 'id',
    useEffect: (run, deps) => {
      const index = cursor++
      if (slots[index]?.every((value, at) => Object.is(value, deps[at]))) return
      slots[index] = deps
      effects.push(run)
    },
  }
  const setSearchParams = update => { state.pending = update(state.params) }
  const managed = () => ({
    state: state.accounts,
    editing: undefined,
    rows: ['bot-a', 'bot-b'].map(endpointId => ({
      endpointId, can: { edit: true }, disabled: state.disabled,
      edit: () => { state.edits.push(endpointId); state.dirty = true },
    })),
  })
  const mocks = {
    react,
    'react/jsx-runtime': { jsx: () => null, jsxs: () => null, Fragment: 'fragment' },
    'react-router-dom': { useSearchParams: () => [state.params, setSearchParams] },
    '../../i18n': { useI18n: () => ({ t: message => message }) },
    '../../hooks/use-console-access': { useConsoleAccess: () => ({}) },
    '../../utils/console-access.mjs': { hasConsolePermission: () => true },
    './adapter-accounts': { useManagedAccounts: managed },
    './adapter-accounts-model.mjs': { adapterAccountsView: () => ({ hostAccounts: true, managerHint: '' }) },
  }
  const module = { exports: {} }
  const code = ts.transpileModule(`${source}\nexport { ConnectionManagement }`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new Function('require', 'module', 'exports', code)(name => mocks[name] ?? {}, module, module.exports)
  const render = () => {
    for (let updates = 0; ; updates++) {
      assert.ok(updates < UPDATE_LIMIT, 'too many updates (React #185)')
      state.dirty = false
      cursor = 0
      effects = []
      module.exports.ConnectionManagement({ adapter: 'sandbox', refreshKey: 0 })
      for (const run of effects) run()
      if (state.dirty) continue
      if (!state.pending) return
      state.params = state.pending
      state.pending = undefined
    }
  }
  render()
  return { state, render, open: next => { state.params = new URLSearchParams(next); render() } }
}

test('?edit=<account> opens that account once and leaves the URL', () => {
  const page = mountConnectionManagement('tab=settings&edit=bot-a')
  assert.deepEqual(page.state.edits, ['bot-a'])
  assert.equal(page.state.params.toString(), 'tab=settings')
})

test('the same link opens the editor again later, and another account\'s link opens that account', () => {
  const page = mountConnectionManagement('tab=settings&edit=bot-a')
  page.open('tab=settings&edit=bot-a')
  page.open('tab=settings&edit=bot-b')
  assert.deepEqual(page.state.edits, ['bot-a', 'bot-a', 'bot-b'])
})

test('?edit waits until the accounts are loaded and may be changed', () => {
  const page = mountConnectionManagement('')
  page.state.accounts = 'loading'
  page.open('tab=settings&edit=bot-a')
  page.state.accounts = 'ready'
  page.state.disabled = true
  page.render()
  assert.deepEqual(page.state.edits, [])
  page.state.disabled = false
  page.render()
  assert.deepEqual(page.state.edits, ['bot-a'])
  assert.equal(page.state.params.toString(), 'tab=settings')
})
