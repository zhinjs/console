import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const style = read('client/style.css')
const shell = read('console-ui/src/shell.css')

/** Body of the first rule whose selector list ends with `selector`. */
function rule(css, selector) {
  const start = css.indexOf(`${selector} {`)
  assert.notEqual(start, -1, `${selector} is styled`)
  return css.slice(start, css.indexOf('}', start))
}

test('page panels use the same radius and shadow as the sidebar and top bar', () => {
  const sidebar = rule(shell, '.console-sidebar:not(.is-mobile)')
  assert.match(sidebar, /border-radius: var\(--console-radius-4\);/)
  assert.match(sidebar, /box-shadow: var\(--console-elevation-2\);/)
  const radii = [...style.matchAll(/--console-card-radius: ([^;]+);/g)].map(match => match[1])
  assert.ok(radii.length >= 2, 'set on the root and inside PageShell containers')
  assert.deepEqual([...new Set(radii)], ['var(--console-radius-4)'])
  const shadows = [...style.matchAll(/--console-card-elevation: ([^;]+);/g)].map(match => match[1])
  assert.deepEqual([...new Set(shadows)], ['var(--console-elevation-2)'], 'light, dark and system')
})

test('segments and chips share the sidebar selected state instead of solid primary', () => {
  const active = rule(shell, '.console-nav-item.is-active')
  const selected = rule(style, '.console-chip[aria-current="page"]')
  for (const declaration of ['background: hsl(var(--console-primary-soft));', 'color: hsl(var(--console-brand-text));']) {
    assert.ok(active.includes(declaration), `sidebar: ${declaration}`)
    assert.ok(selected.includes(declaration), `pages: ${declaration}`)
  }
})

test('page content lines up with the top bar edges on desktop', () => {
  assert.match(shell, /\.console-topbar-chrome \{\s*padding: var\(--console-space-3\) var\(--console-space-3\) 0;/)
  assert.match(shell, /\.console-main-inner \{\s*padding-top: var\(--console-space-4\);\s*padding-inline: var\(--console-space-3\);/)
})

test('chat keeps its own secondary buttons, and only real filters get the selected fill', () => {
  assert.match(style, /:where\(\.im-layout\) \.console-button:is\(\[data-variant="soft"\], \[data-variant="secondary"\]\)/)
  assert.match(style, /\.console-button\[aria-pressed="true"\]:is\(\[data-variant="soft"\], \[data-variant="secondary"\], \[data-variant="outline"\]\)/)
  assert.doesNotMatch(style, /\.console-button\[aria-pressed="true"\]:not\(/, 'ghost show/hide toggles stay plain')
})
