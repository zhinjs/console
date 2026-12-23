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
  assert.deepEqual([...new Set(shadows)], ['var(--console-elevation-2)', 'inherit'], 'light, dark and system')
  // The library sets the elevation again inside every PageShell container; the page must keep the root's.
  assert.match(rule(style, ':where(.console-cq) > :where(*)'), /--console-card-elevation: inherit;/)
  // The chat sits in such a container too and must not pick up the pages' hover shadow.
  assert.match(rule(style, '\n.im-layout'), /--console-card-hover-elevation: var\(--console-elevation-2\);/)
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

test('pages name colours by role, not by palette step', () => {
  const palette = /\b(?:bg|text|border|ring|from|to|via|divide)-(?:rose|red|amber|yellow|emerald|green|teal|cyan|sky|blue|indigo|violet|slate|gray|zinc)-\d{2,3}\b/
  for (const file of [
    'pages/dashboard.tsx', 'pages/schedules.tsx', 'pages/inference/Profiles.tsx', 'pages/database/schema-editor.tsx',
    'pages/database/schema-table-view.tsx', 'components/AgentSessionPicker.tsx', 'components/FirstRunChecklist.tsx',
    'components/SystemRingGauges.tsx', 'components/PageTabs.tsx',
  ]) assert.doesNotMatch(read(`console-ui/src/${file}`), palette, file)
  assert.doesNotMatch(read('console-ui/src/pages/schedules.css'), /#[0-9a-f]{3,8}\b|rgba?\(/i, 'schedules.css reads tokens')
})

test('page tabs are the shared segmented control', () => {
  const tabs = read('console-ui/src/components/PageTabs.tsx')
  assert.match(tabs, /className="console-segmented /)
  assert.match(tabs, /className="console-segment /)
  assert.match(tabs, /role="tab"\n\s+aria-selected=\{active\}/)
})

test('a scheduled task keeps its title visible on phones', () => {
  const narrow = read('console-ui/src/pages/schedules.css').split('@container (width < 40rem)').at(-1)
  assert.match(narrow, /\.console-cron-title \{\s*flex-basis: 100%;/)
})

test('a keyboard-focused button shows a ring', () => {
  const ring = rule(style, '.console-button:focus-visible')
  assert.match(ring, /outline: var\(--console-border-focus\) solid/)
  assert.ok(style.indexOf('.console-button:focus-visible {') > style.indexOf('.console-control:focus-visible {'), 'after the reset it overrides')
})
