import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import postcss from 'postcss'

const read = path => readFileSync(new URL(`../console-ui/src/pages/logs/${path}`, import.meta.url), 'utf8')
const css = postcss.parse(read('disclosure.css'))

/** Declarations that apply to the toolbar actions: the base rule plus every width range, in source order. */
function actionRules() {
  const rules = []
  css.walkRules('.console-log-toolbar-actions', rule => {
    const decls = {}
    rule.walkDecls(decl => { decls[decl.prop] = decl.value })
    rules.push({ media: rule.parent.type === 'atrule' ? rule.parent.params : null, decls })
  })
  return rules
}

test('log toolbar actions wrap at every width instead of being clipped by the workbench', () => {
  const rules = actionRules()
  const base = Object.assign({}, ...rules.filter(rule => rule.media === null).map(rule => rule.decls))
  // The workbench is overflow: clip, so a button past its edge can be neither seen nor scrolled to.
  assert.equal(base['flex-wrap'], 'wrap')
  assert.equal(base['min-width'], '0')
  for (const { media, decls } of rules.filter(rule => rule.media !== null)) {
    assert.equal(decls['flex-wrap'] ?? 'wrap', 'wrap', media)
  }
  // Right-aligned ranges need `safe`: plain flex-end pushes an over-wide row past the left edge,
  // where nothing can scroll.
  for (const range of ['(width < 40rem)', '(width >= 48rem)']) {
    const decls = Object.assign({}, ...rules.filter(rule => rule.media === range).map(rule => rule.decls))
    assert.equal(decls['justify-content'], 'safe flex-end', range)
  }
})

test('a long source name is shortened inside its button and stays readable in the title', () => {
  const button = read('LogWorkbench.tsx').match(/<Button[^\n]*aria-controls="log-source-directory"[^\n]*<\/Button>/u)?.[0]
  assert.ok(button)
  assert.match(button, /className="max-w-full"/u)
  assert.match(button, /title=\{state\.source \|\| undefined\}/u)
  assert.match(button, /<span className="min-w-0 truncate leading-normal">\{state\.source \?/u)
})
