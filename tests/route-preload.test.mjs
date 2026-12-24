import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const dataUrl = code => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
const compile = (path, stubs = {}) => {
  let code = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  for (const [name, url] of Object.entries(stubs)) code = code.replaceAll(`'${name}'`, `'${url}'`).replaceAll(`"${name}"`, `"${url}"`)
  for (const name of ['react/jsx-runtime', 'react-router-dom', 'react']) code = code.replaceAll(`'${name}'`, `'${import.meta.resolve(name)}'`).replaceAll(`"${name}"`, `"${import.meta.resolve(name)}"`)
  return import(dataUrl(code))
}
const { lazyPage } = await compile('console-ui/src/lazy-page.tsx', { './components/StatusState': dataUrl('export const StatusState = () => "loading"') })
const { preloadRoute, stripBasename } = await compile('console-ui/src/route-preload.ts')
const Page = ({ name }) => `page ${name}`

test('a preloaded page renders at once, without the loading state', async () => {
  let loads = 0
  const Lazy = lazyPage(async () => { loads += 1; return { default: Page } })
  await Promise.all([Lazy.preload(), Lazy.preload()])
  assert.match(renderToString(createElement(Lazy, { name: 'a' })), /page a/)
  assert.equal(loads, 1, 'one download however often it is asked for')
})

test('a page that is not loaded yet shows the loading state', () => {
  const Lazy = lazyPage(async () => ({ default: Page }))
  assert.match(renderToString(createElement(Lazy, { name: 'a' })), /loading/)
})

test('a failed preload stays silent and the page loads its code again', async () => {
  let loads = 0
  const Lazy = lazyPage(async () => { if (++loads === 1) throw new Error('offline'); return { default: Page } })
  await Lazy.preload()
  await Lazy.preload()
  assert.equal(loads, 2)
  assert.match(renderToString(createElement(Lazy, { name: 'b' })), /page b/)
})

test('a path preloads the page its route renders, and only that one', () => {
  const asked = []
  const route = (path, name) => ({ path, element: createElement(Object.assign(() => null, { preload: async () => { asked.push(name) } })) })
  const routes = [route('/plugins', 'plugins'), route('/plugins/:name', 'plugin'), route('/scope/:adapter/:endpointId/*', 'chat'),
    { path: '/dashboard', element: createElement('div') }, { path: '/none' }]
  for (const path of ['/plugins', '/plugins/music', '/scope/icqq/1/group%3A2', '/dashboard', '/none', '/missing']) preloadRoute(routes, path)
  assert.deepEqual(asked, ['plugins', 'plugin', 'chat'])
})

test('links outside of the Console pages base are left alone', () => {
  assert.equal(stripBasename('/zhin/plugins', '/zhin'), '/plugins')
  assert.equal(stripBasename('/zhin', '/zhin/'), '/')
  assert.equal(stripBasename('/zhinx/plugins', '/zhin'), null)
  assert.equal(stripBasename('/plugins'), '/plugins')
})

test('a signed-in start downloads the shell, the shared library and the current page together', () => {
  const main = read('client/main.tsx')
  const block = main.slice(main.indexOf('async function prepareShell'), main.indexOf('function ConsoleConnection'))
  assert.match(block, /ConsoleWebHost\.preload\(\)/)
  assert.match(block, /preloadRoute\(app\.getRoutes\(\), /)
  assert.match(block, /initialSession\.authed \? prepareShell\(\) : LoginPage\.preload\(\)/)
  const early = read('client/early.ts')
  for (const start of ['startConsoleSession()', 'startEntriesRequest()', 'import("./host/ConsoleWebHost")']) {
    assert.ok(early.indexOf(start) > early.indexOf('if (initialSession.authed) {'), start)
  }
})
