import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const source = await readFile(new URL('../console-ui/src/components/SlideOverDrawer.tsx', import.meta.url), 'utf8')

class FakeElement {
  isConnected = true
  focus() { document.activeElement = this }
}

/** Renders the drawer over a stubbed Radix and returns the props its content got. */
function contentProps() {
  let props
  const part = ({ children }) => createElement('div', null, children)
  const mocks = {
    'radix-ui': { Dialog: { Root: part, Portal: part, Overlay: part, Title: part, Description: part, Close: part, Content: (given) => { props = given; return null } } },
    '@zhin.js/ui': { cn: (...values) => values.filter(Boolean).join(' ') },
    '../i18n': { useI18n: () => ({ t: (text) => text }) },
  }
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', output)((name) => mocks[name] ?? require(name), module, module.exports)
  renderToStaticMarkup(createElement(module.exports.SlideOverDrawer, { open: true, onOpenChange() {}, title: 'x', children: null }))
  return props
}

test('SlideOverDrawer gives the focus back to the button that opened it by state', (t) => {
  const body = {}
  const saved = { document: globalThis.document, HTMLElement: globalThis.HTMLElement }
  t.after(() => Object.assign(globalThis, saved))
  globalThis.HTMLElement = FakeElement
  globalThis.document = { body, activeElement: body }

  const openAndClose = (opener, focusedAfterClose = body) => {
    const props = contentProps()
    document.activeElement = opener
    props.onOpenAutoFocus()
    document.activeElement = focusedAfterClose
    const event = new Event('close', { cancelable: true })
    props.onCloseAutoFocus(event)
    return event.defaultPrevented
  }

  const button = new FakeElement()
  assert.equal(openAndClose(button), true)
  assert.equal(document.activeElement, button)

  const elsewhere = new FakeElement()
  assert.equal(openAndClose(button, elsewhere), false)
  assert.equal(document.activeElement, elsewhere, 'a focus the page moved on purpose stays')

  const removed = new FakeElement()
  removed.isConnected = false
  assert.equal(openAndClose(removed), false)
  assert.equal(document.activeElement, body)
})
