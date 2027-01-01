import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { createFileDraftSessions } from '../console-ui/src/pages/files/draft-session.mjs'
import * as fileTreeModel from '../console-ui/src/pages/files/file-tree-model.mjs'
import { outcomeFromFileSave } from '../console-ui/src/components/apply-outcome-model.mjs'
import { localeModule, isLocaleImport } from './locale-fixture.mjs'

const require = createRequire(import.meta.url)
const pageSource = await readFile(new URL('../console-ui/src/pages/files/files-page.tsx', import.meta.url), 'utf8')
const editorSource = await readFile(new URL('../console-ui/src/pages/files/file-editor.tsx', import.meta.url), 'utf8')

// Execute production component handlers with the same effect/cleanup ordering as React.
function runtime() {
  const slots = []; let cursor = 0, dirty = false, effects = [], render, value
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]))
  const hooks = {
    useState(initial) {
      const i = cursor++
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial
      return [slots[i], next => { const result = typeof next === 'function' ? next(slots[i]) : next; if (!Object.is(result, slots[i])) { slots[i] = result; dirty = true } }]
    },
    useRef(initial) { const i = cursor++; return slots[i] ?? (slots[i] = { current: initial }) },
    useMemo(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { deps, value: fn() }; return slots[i].value },
    useCallback(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { deps, fn }; return slots[i].fn },
    useEffect(fn, deps) {
      const i = cursor++
      if (!same(slots[i]?.deps, deps)) {
        const old = slots[i]; slots[i] = { deps, cleanup: old?.cleanup }
        effects.push(() => { old?.cleanup?.(); slots[i].cleanup = fn() })
      }
    },
  }
  return {
    hooks,
    mount(fn) { render = fn; return this.render() },
    invalidate() { dirty = true },
    render() {
      let count = 0
      do { assert.ok(++count < 30, 'query navigation must settle'); dirty = false; cursor = 0; value = render(); const pending = effects; effects = []; pending.forEach(fn => fn()) } while (dirty)
      return value
    },
    async settle() { for (let i = 0; i < 8; i++) { await Promise.resolve(); this.render() }; return value },
    unmount() { for (const slot of slots) slot?.cleanup?.(); slots.length = 0; effects = [] },
    get value() { return value },
  }
}
const elements = value => value && typeof value === 'object' ? [value, ...[value.props?.children, value.props?.actions].flat(Infinity).flatMap(elements)] : []
const find = (r, type) => elements(r.value).find(item => item.type === type)
const text = value => typeof value === 'string' || typeof value === 'number' ? String(value) : value && typeof value === 'object' ? [value.props?.children].flat(Infinity).map(text).join('') : ''

// An older Host ignores `path` / `query` and answers the snapshot again.
const oldHostRpc = async () => ({ tree: [] })

function fixture(initialQuery = '', treeRead = { data: [], loaded: true, error: null }, rpc = oldHostRpc) {
  const r = runtime(), sessions = createFileDraftSessions(), updates = [], calls = [], rpcCalls = []
  let manager = { name: 'host-A' }, scope = 'scope-A', active = true, params = new URLSearchParams(initialQuery), demo = false
  // A stable read object, like React state between renders; retry counts Host tree reads.
  const read = { loading: false, ...treeRead, refreshes: 0 }
  read.refresh = async () => { read.refreshes += 1 }
  globalThis.window = { addEventListener() {}, removeEventListener() {} }
  const setSearchParams = (next, options) => { params = typeof next === 'function' ? next(params) : next; updates.push({ query: params.toString(), options }); r.invalidate() }
  const mocks = {
    react: { ...r.hooks },
    'react-router-dom': { useSearchParams: () => [params, setSearchParams] },
    '../../utils/console-client': { getConsoleTransport: () => manager },
    './draft-session.mjs': { createFileDraftSessions: () => sessions },
    '../../utils/useInboxCacheScope': { useInboxCacheScope: () => scope },
    '../../utils/inbox-cache': { isInboxCacheScopeActive: () => active },
    '../../utils/console-access.mjs': { hasConsolePermission: () => !demo },
    '../../hooks/use-console-read': { useConsoleRead: () => read },
    '../../utils/console-rpc': { requestConsole: async request => { rpcCalls.push(request); return rpc(request) } },
    './file-tree-model.mjs': fileTreeModel,
    '@zhin.js/ui': { Input: 'input', ConfirmDialog: 'confirm-dialog', PageHeader: 'page-header', EmptyState: 'empty', Card: 'article', CardContent: 'section', Button: 'button', Badge: 'span', Alert: 'aside', AlertDescription: 'p', ErrorAlert: 'aside', ScrollArea: 'div' },
    '../../utils/read-error.mjs': { readErrorSummary: value => String(value) },
    './file-tree.css': {}, './file-icons': { getFileIcon: () => null }, './language': { getLanguage: () => 'text' },
    './file-editor': { FileEditor: 'file-editor' }, './tree-node': { TreeNode: 'tree-node' },
    './code-editor': { CodeEditor: 'code-editor' },
    '../../components/ApplyFeedback': { ApplyFeedback: 'apply-feedback' }, '../../components/apply-outcome-model.mjs': { outcomeFromFileSave },
    '../../components/StatusState': { StatusState: 'status-state' }, '../ops/load-state': { OpsLoadState: 'aside' },
    '../../components/connection-required': { ConnectionRequiredState: 'connection-required' },
    'lucide-react': new Proxy({}, { get: () => 'i' }),
  }
  function compile(source) {
    const module = { exports: {} }
    const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
    new Function('require', 'exports', 'module', code)(name => isLocaleImport(name) ? localeModule : Object.hasOwn(mocks, name) ? mocks[name] : require(name), module.exports, module)
    return module.exports
  }
  const page = compile(pageSource), editor = compile(editorSource)
  const installManager = current => {
    current.readFile = async path => { calls.push({ host: current.name, type: 'read', path }); return { content: `${current.name}:${path}` } }
    current.saveFile = async (path, content) => { calls.push({ host: current.name, type: 'save', path, content }); throw new Error('save denied') }
  }
  installManager(manager)
  return {
    r, page, editor, sessions, calls, updates, read, rpcCalls,
    get manager() { return manager }, get query() { return params },
    mount() {
      // Render the keyed production session just as React does under the scope boundary.
      const outer = page.default()
      return r.mount(() => typeof outer.type === 'function' ? outer.type(outer.props) : page.default())
    },
    navigate(path) { params = new URLSearchParams({ path }); r.render() },
    setQuery(path) { params = new URLSearchParams({ path }) },
    switchHost() { manager = { name: 'host-B' }; installManager(manager); scope = 'scope-B' },
    setActive(value) { active = value }, setDemo(value) { demo = value },
  }
}

test('deep links decode once and select files beyond the shallow tree through existing readFile', async () => {
  const path = 'src/nested/deeper/中文 + %.ts', f = fixture(new URLSearchParams({ path }).toString())
  f.mount()
  const editor = find(f.r, 'file-editor')
  assert.equal(editor?.props.filePath, path)
  assert.equal(await editor.props.readFile(path), `host-A:${path}`)
  assert.deepEqual(f.calls, [{ host: 'host-A', type: 'read', path }])
})

test('returning through a deep link asks before discarding the original Host draft; cancel consumes the request', () => {
  const f = fixture(); f.sessions.get(f.manager).selected = 'src/before.ts'; f.mount()
  find(f.r, 'file-editor').props.onDraftChange({ content: 'draft A', originalContent: 'original A' })
  f.r.unmount()
  f.setQuery('src/after.ts'); f.mount()
  assert.equal(find(f.r, 'file-editor').props.filePath, 'src/before.ts')
  assert.equal(find(f.r, 'file-editor').props.draft.content, 'draft A')
  assert.equal(find(f.r, 'confirm-dialog').props.open, true)
  find(f.r, 'confirm-dialog').props.onOpenChange(false); f.r.render()
  assert.equal(find(f.r, 'confirm-dialog').props.open, false)
  assert.equal(f.query.get('path'), 'src/before.ts')
  f.r.render()
  assert.equal(find(f.r, 'confirm-dialog').props.open, false)
  assert.equal(f.sessions.get(f.manager).drafts.get('src/before.ts').content, 'draft A')
  assert.equal(f.calls.length, 0)
})

test('confirming a requested file discards only the prior draft and the dialog close cannot restore the old URL', () => {
  const f = fixture(); f.sessions.get(f.manager).selected = 'src/before.ts'; f.mount()
  find(f.r, 'file-editor').props.onDraftChange({ content: 'draft A', originalContent: 'original A' })
  f.sessions.get(f.manager).drafts.set('src/other.ts', { content: 'untouched', originalContent: '' })
  f.navigate('src/after.ts')
  const dialog = find(f.r, 'confirm-dialog')
  dialog.props.onConfirm(); dialog.props.onOpenChange(false); f.r.render()
  assert.equal(find(f.r, 'file-editor').props.filePath, 'src/after.ts')
  assert.equal(f.query.get('path'), 'src/after.ts')
  assert.equal(f.sessions.get(f.manager).drafts.has('src/before.ts'), false)
  assert.equal(f.sessions.get(f.manager).drafts.get('src/other.ts').content, 'untouched')
  find(f.r, 'file-editor').props.onClose(); f.r.render()
  assert.equal(find(f.r, 'file-editor'), undefined)
  assert.equal(f.query.has('path'), false)
})

test('existing editor save failure preserves linked-file content and dirty draft without automatic retry', async () => {
  const f = fixture('path=src%2Fa.ts'); f.sessions.get(f.manager).selected = 'src/a.ts'; f.mount()
  const props = find(f.r, 'file-editor').props
  f.r.unmount(); f.r.mount(() => f.editor.FileEditor(props)); await f.r.settle()
  find(f.r, 'code-editor').props.onChange('modified'); f.r.render()
  const save = elements(f.r.value).find(item => item.type === 'button' && item.props.onClick && item.props.variant === 'primary')
  assert.ok(save)
  await save.props.onClick(); await f.r.settle()
  assert.equal(find(f.r, 'code-editor').props.value, 'modified')
  assert.equal(f.sessions.get(f.manager).drafts.get('src/a.ts').content, 'modified')
  assert.equal(f.calls.filter(call => call.type === 'save').length, 1)
})

test('Host authority retires the previous session and new reads use only the new manager', async () => {
  const f = fixture('path=src%2Fa.ts'); f.sessions.get(f.manager).selected = 'src/a.ts'; f.mount()
  const oldManager = f.manager
  find(f.r, 'file-editor').props.onDraftChange({ content: 'private A draft', originalContent: 'original' })
  const before = f.page.default()
  f.switchHost()
  const after = f.page.default()
  assert.notEqual(before.key, after.key)
  f.r.unmount(); f.mount()
  const editor = find(f.r, 'file-editor')
  assert.equal(editor.props.draft, undefined)
  await editor.props.readFile(editor.props.filePath)
  assert.equal(f.calls.at(-1).host, 'host-B')
  assert.equal(f.sessions.get(oldManager).drafts.get('src/a.ts').content, 'private A draft')
  f.setActive(false)
  // An inactive authority never renders the old session; it shows the shared re-login state instead of a blank page.
  assert.equal(f.page.default().type, 'connection-required')
})

const nestedTree = [
  { type: 'directory', name: 'src', path: 'src', children: [
    { type: 'directory', name: 'a', path: 'src/a', children: [
      { type: 'directory', name: 'b', path: 'src/a/b', children: [
        { type: 'file', name: 'target.ts', path: 'src/a/b/target.ts' },
        { type: 'directory', name: 'deep', path: 'src/a/b/deep', children: [] },
      ] },
    ] },
    { type: 'file', name: 'index.ts', path: 'src/index.ts' },
  ] },
  { type: 'file', name: 'package.json', path: 'package.json' },
]

test('a deep link expands every ancestor directory of the linked file in the tree', () => {
  const f = fixture('path=src%2Fa%2Fb%2Ftarget.ts', { data: nestedTree, loaded: true, error: null })
  f.mount()
  const root = elements(f.r.value).find(item => item.type === 'tree-node' && item.props.node.path === 'src')
  assert.equal(root.props.selectedPath, 'src/a/b/target.ts')
  assert.ok(root.props.expansion, 'the page owns expansion so it can reveal nested files')
  for (const ancestor of ['src', 'src/a', 'src/a/b']) assert.equal(root.props.expansion.get(ancestor), true, ancestor)
  assert.equal(root.props.expansion.has('src/a/b/deep'), false)
  // A manual collapse is kept until the selection changes.
  root.props.onToggle('src/a', false); f.r.render()
  assert.equal(elements(f.r.value).find(item => item.type === 'tree-node').props.expansion.get('src/a'), false)
  assert.doesNotMatch(text(f.r.value), /文件树中没有/)
})

test('a deep link to a path the loaded tree does not contain explains it instead of silently showing nothing', async () => {
  const missing = fixture('path=src%2Fa%2Fgone.ts', { data: nestedTree, loaded: true, error: null })
  missing.mount()
  assert.match(text(missing.r.value), /文件树中没有 src\/a\/gone\.ts/)
  assert.equal(find(missing.r, 'file-editor').props.filePath, 'src/a/gone.ts', 'the Host read still decides and reports the final error')
  const deep = fixture('path=src%2Fa%2Fb%2Fdeep%2Fx.ts', { data: nestedTree, loaded: true, error: null })
  deep.mount()
  // An older Host answers the directory read with the snapshot, so the depth notice stays.
  await deep.r.settle()
  assert.match(text(deep.r.value), /超出 Host 文件树返回的目录深度/)
  for (const ancestor of ['src', 'src/a', 'src/a/b', 'src/a/b/deep']) assert.equal(find(deep.r, 'tree-node').props.expansion.get(ancestor), true)
})

test('file-name search filters only the loaded tree, says so, and selecting a result reveals it', () => {
  const f = fixture('', { data: nestedTree, loaded: true, error: null })
  f.mount()
  const input = find(f.r, 'input')
  assert.ok(input, 'a search field is rendered once the tree has entries')
  assert.equal(input.props['aria-label'], '搜索文件名')
  input.props.onChange({ target: { value: 'TARGET' } }); f.r.render()
  assert.equal(find(f.r, 'tree-node'), undefined)
  assert.match(text(f.r.value), /仅搜索已加载的目录/)
  const results = elements(f.r.value).filter(item => item.type === 'button' && item.props['data-search-result'])
  assert.deepEqual(results.map(item => item.props.title), ['src/a/b/target.ts'])
  results[0].props.onClick(); f.r.render()
  assert.equal(find(f.r, 'file-editor').props.filePath, 'src/a/b/target.ts')
  assert.equal(f.query.get('path'), 'src/a/b/target.ts')
  assert.equal(find(f.r, 'input').props.value, '')
  assert.equal(find(f.r, 'tree-node').props.expansion.get('src/a/b'), true)
  find(f.r, 'input').props.onChange({ target: { value: 'nothing-here' } }); f.r.render()
  assert.match(text(f.r.value), /已加载的目录中没有名称包含「nothing-here」的文件/)
})

test('a failed tree read shows the error with retry and no empty state', async () => {
  const f = fixture('', { data: [], loaded: false, error: 'tree denied' })
  f.mount()
  assert.equal(find(f.r, 'empty'), undefined, 'an error is not an empty directory')
  const alerts = elements(f.r.value).filter(item => item.type === 'aside' && item.props.onRetry)
  assert.equal(alerts.length, 1, 'exactly one retry entry point')
  await alerts[0].props.onRetry()
  assert.equal(f.read.refreshes, 1)
  // A refresh failure with a cached tree keeps the tree and still offers retry.
  const stale = fixture('', { data: nestedTree, loaded: true, error: 'refresh failed' })
  stale.mount()
  assert.ok(find(stale.r, 'tree-node'))
  assert.equal(elements(stale.r.value).filter(item => item.type === 'aside' && item.props.onRetry).length, 1)
})

test('a failed file read shows the error with retry instead of an empty editor, and retry reloads it', async () => {
  const f = fixture()
  let attempts = 0
  const props = { filePath: 'src/a.ts', readOnly: false, onClose() {}, onDraftChange() {}, saveFile: async () => {},
    readFile: async () => { attempts += 1; if (attempts === 1) throw new Error('read denied'); return 'loaded text' } }
  f.r.mount(() => f.editor.FileEditor(props)); await f.r.settle()
  assert.equal(find(f.r, 'code-editor'), undefined, 'no blank editable buffer after a failed read')
  assert.match(text(f.r.value), /read denied/)
  const retry = elements(f.r.value).find(item => item.type === 'button' && text(item).includes('重试'))
  assert.ok(retry)
  await retry.props.onClick(); await f.r.settle()
  assert.equal(attempts, 2)
  assert.equal(find(f.r, 'code-editor').props.value, 'loaded text')
})

test('saving says a restart is needed when the Host reports it, and only then', async () => {
  const f = fixture()
  let reply = { success: true, restartRequired: true }
  const props = { filePath: 'zhin.config.yml', readOnly: false, onClose() {}, onDraftChange() {},
    readFile: async () => 'a: 1', saveFile: async () => { if (reply instanceof Error) throw reply; return reply } }
  f.r.mount(() => f.editor.FileEditor(props)); await f.r.settle()
  const save = async value => {
    find(f.r, 'code-editor').props.onChange(value); f.r.render()
    elements(f.r.value).find(item => item.type === 'button' && text(item).includes('保存')).props.onClick()
    await f.r.settle()
  }
  await save('a: 2')
  assert.equal(find(f.r, 'apply-feedback').props.outcome.kind, 'restart')
  assert.doesNotMatch(text(f.r.value), /已保存/)
  reply = { success: true, restartRequired: false }
  await save('a: 3')
  assert.equal(find(f.r, 'apply-feedback'), undefined)
  assert.match(text(f.r.value), /已保存/)
  reply = { success: true, restartRequired: false, applicationError: 'invalid' }
  await save('a: [')
  assert.equal(find(f.r, 'apply-feedback').props.outcome.kind, 'failed')
  reply = new Error('save denied')
  await save('a: 5')
  assert.equal(find(f.r, 'apply-feedback'), undefined, 'a failed save has no outcome')
  assert.match(text(f.r.value), /保存失败/)
})

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

test('a deep link past the snapshot depth is located by reading each cut-off directory on a newer Host', async () => {
  const listings = {
    'src/a/b/deep': [{ type: 'directory', name: 'more', path: 'src/a/b/deep/more', children: [] }],
    'src/a/b/deep/more': [{ type: 'file', name: 'x.ts', path: 'src/a/b/deep/more/x.ts' }],
  }
  const f = fixture('path=src%2Fa%2Fb%2Fdeep%2Fmore%2Fx.ts', { data: nestedTree, loaded: true, error: null },
    async request => request.path ? { path: request.path, tree: listings[request.path] ?? [] } : { tree: [] })
  f.mount()
  assert.match(text(f.r.value), /正在文件树中定位/)
  await f.r.settle(); await f.r.settle()
  assert.deepEqual(f.rpcCalls.map(call => call.path), ['src/a/b/deep', 'src/a/b/deep/more'])
  assert.doesNotMatch(text(f.r.value), /定位|超出/)
  const root = find(f.r, 'tree-node')
  for (const ancestor of ['src', 'src/a', 'src/a/b', 'src/a/b/deep', 'src/a/b/deep/more']) assert.equal(root.props.expansion.get(ancestor), true)
  assert.match(JSON.stringify(root.props.node), /src\/a\/b\/deep\/more\/x\.ts/)
})

test('a listed empty directory makes a deep link missing, and an older Host keeps the depth notice', async () => {
  const empty = fixture('path=src%2Fa%2Fb%2Fdeep%2Fx.ts', { data: nestedTree, loaded: true, error: null },
    async request => ({ path: request.path, tree: [] }))
  empty.mount(); await empty.r.settle()
  assert.match(text(empty.r.value), /文件树中没有 src\/a\/b\/deep\/x\.ts/)
  const old = fixture('path=src%2Fa%2Fb%2Fdeep%2Fx.ts', { data: nestedTree, loaded: true, error: null })
  old.mount(); await old.r.settle()
  assert.equal(old.rpcCalls.length, 1)
  assert.match(text(old.r.value), /超出 Host 文件树返回的目录深度/)
})

test('expanding a cut-off directory reads it; a failed read falls back to the depth notice', async () => {
  const f = fixture('', { data: nestedTree, loaded: true, error: null },
    async request => ({ path: request.path, tree: [{ type: 'file', name: 'y.ts', path: `${request.path}/y.ts` }] }))
  f.mount()
  find(f.r, 'tree-node').props.onToggle('src/a/b/deep', true)
  await f.r.settle()
  assert.deepEqual(f.rpcCalls, [{ type: 'files:tree', path: 'src/a/b/deep' }])
  assert.match(JSON.stringify(find(f.r, 'tree-node').props.node), /src\/a\/b\/deep\/y\.ts/)
  // A directory the snapshot already lists is not read again.
  find(f.r, 'tree-node').props.onToggle('src/a', true); await f.r.settle()
  assert.equal(f.rpcCalls.length, 1)
  const failing = fixture('path=src%2Fa%2Fb%2Fdeep%2Fx.ts', { data: nestedTree, loaded: true, error: null }, async () => { throw new Error('denied') })
  failing.mount(); await failing.r.settle()
  assert.match(text(failing.r.value), /超出 Host 文件树返回的目录深度/)
})

test('file-name search asks a newer Host for project-wide matches and says when results were cut', async () => {
  const f = fixture('', { data: nestedTree, loaded: true, error: null }, async request => request.query === 'deep'
    ? { matches: [{ type: 'directory', name: 'deep', path: 'src/a/b/deep' }, { type: 'file', name: 'deep.ts', path: 'src/a/b/deep/more/deep.ts' }], truncated: true }
    : { matches: [], truncated: false })
  f.mount()
  find(f.r, 'input').props.onChange({ target: { value: 'deep' } }); f.r.render()
  assert.match(text(f.r.value), /仅搜索已加载的目录/, 'the loaded tree answers until the Host replies')
  await wait(300); await f.r.settle()
  assert.deepEqual(f.rpcCalls, [{ type: 'files:tree', query: 'deep' }])
  const results = elements(f.r.value).filter(item => item.type === 'button' && item.props['data-search-result'])
  assert.deepEqual(results.map(item => item.props.title), ['src/a/b/deep/more/deep.ts'])
  assert.match(text(f.r.value), /已搜索整个项目，结果较多，只显示前 1 个/)
  find(f.r, 'input').props.onChange({ target: { value: 'zzz' } }); f.r.render()
  assert.match(text(f.r.value), /正在搜索整个项目/)
  await wait(300); await f.r.settle()
  assert.match(text(f.r.value), /项目中没有名称包含「zzz」的文件/)
  f.r.unmount()
})

test('a failed project search falls back to the loaded tree note and is not sent twice', async () => {
  let fail = false
  const f = fixture('', { data: nestedTree, loaded: true, error: null }, async request => {
    if (fail) throw new Error('network')
    return { matches: [], truncated: false, query: request.query }
  })
  f.mount()
  find(f.r, 'input').props.onChange({ target: { value: 'target' } }); f.r.render()
  await wait(300); await f.r.settle(); await wait(300); await f.r.settle()
  assert.equal(f.rpcCalls.length, 1, 'learning that the Host searches does not resend the same query')
  fail = true
  find(f.r, 'input').props.onChange({ target: { value: 'targ' } }); f.r.render()
  await wait(300); await f.r.settle()
  assert.doesNotMatch(text(f.r.value), /正在搜索整个项目/)
  assert.match(text(f.r.value), /仅搜索已加载的目录/)
  const results = elements(f.r.value).filter(item => item.type === 'button' && item.props['data-search-result'])
  assert.deepEqual(results.map(item => item.props.title), ['src/a/b/target.ts'])
  f.r.unmount()
})

test('a directory read sent before a refresh does not write into the refreshed tree', async () => {
  let release
  const f = fixture('', { data: nestedTree, loaded: true, error: null },
    request => new Promise(resolve => { release = () => resolve({ path: request.path, tree: [{ type: 'file', name: 'old.ts', path: `${request.path}/old.ts` }] }) }))
  f.mount()
  find(f.r, 'tree-node').props.onToggle('src/a/b/deep', true); f.r.render()
  find(f.r, 'page-header').props.actions.props.onClick(); f.r.render()
  release(); await f.r.settle()
  assert.doesNotMatch(JSON.stringify(find(f.r, 'tree-node').props.node), /old\.ts/)
})
