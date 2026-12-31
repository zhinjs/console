import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import postcss from 'postcss'

const css = readFileSync(new URL('../console-ui/src/pages/logs/disclosure.css', import.meta.url), 'utf8')

test('phone log toolbar never pushes its first actions past the unscrollable left edge', () => {
  const actions = {}
  postcss.parse(css).walkAtRules('media', media => {
    if (media.params !== '(width < 40rem)') return
    media.walkRules('.console-log-toolbar-actions', rule => {
      rule.walkDecls(decl => { actions[decl.prop] = decl.value })
    })
  })
  // Five buttons are wider than a 360px phone: they wrap onto a second row.
  assert.equal(actions['flex-wrap'], 'wrap')
  // A single button can still be wider than the row (long source name). Plain flex-end would overflow
  // to the left, where overflow-x cannot scroll; `safe` falls back to the start edge.
  assert.equal(actions['justify-content'], 'safe flex-end')
})
