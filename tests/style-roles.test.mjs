// docs/DESIGN.md §1: pages name colours by role and radii by step, so they stay on the shell's material.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

const root = new URL('../console-ui/src/', import.meta.url)
const files = readdirSync(root, { recursive: true }).map(path => String(path).replaceAll('\\', '/')).sort()
const read = path => readFileSync(new URL(path, root), 'utf8')
const blank = match => match.replace(/[^\n]/g, ' ')
/** Comments carry issue numbers (#125) that read as colours. */
const withoutComments = source => source.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(?<![:'"`/])\/\/.*$/gm, blank)

/** Every match with its line, minus the exceptions listed for that file (each needs a reason). */
function offences(paths, pattern, exceptions = {}) {
  const found = []
  for (const path of paths) {
    withoutComments(read(path)).split('\n').forEach((line, index) => {
      for (const [match] of line.matchAll(pattern)) {
        if (!exceptions[path]?.includes(match)) found.push(`${path}:${index + 1} ${match}`)
      }
    })
  }
  return found
}

const tsx = files.filter(path => path.endsWith('.tsx'))
const css = files.filter(path => path.endsWith('.css'))
const UTILITY = '(?:bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|placeholder|caret|from|via|to|divide|fill|stroke|outline|decoration|shadow|accent)'
const HUES = 'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone'
const PALETTE = new RegExp(`\\b${UTILITY}-(?:(?:${HUES})-\\d{2,3}|(?:white|black)(?![\\w-]))`, 'g')
const RADIUS_CLASS = /\brounded(?:-[a-z]{1,2})?-(?:\[[\d.][^\]]*\]|[234]xl\b)/g
const LITERAL_COLOR = /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|(?<![a-z])rgba?\(|(?<![a-z])(?:hsla?|oklch|oklab|lab|lch)\(\s*\d[^)]*\)/gi

test('the scan covers the Console sources and catches what it is for', () => {
  assert.ok(tsx.length > 100 && css.length > 20)
  assert.deepEqual('bg-rose-500/12 text-white bg-white/45 text-ink'.match(PALETTE), ['bg-rose-500', 'text-white', 'bg-white'])
  assert.deepEqual('ring-offset-white placeholder-zinc-400 border-s-red-500'.match(PALETTE), ['ring-offset-white', 'placeholder-zinc-400', 'border-s-red-500'])
  assert.deepEqual('bg-[#0f1115] shadow-[0_1px_2px_rgba(0,0,0,.1)] bg-[hsl(var(--console-surface))] bg-[oklch(0.5_0.1_20)]'.match(LITERAL_COLOR), ['#0f1115', 'rgba(', 'oklch(0.5_0.1_20)'])
  assert.deepEqual('rounded-[14px] rounded-t-[.9rem] rounded-2xl rounded-md rounded-[var(--console-card-radius)]'.match(RADIUS_CLASS), ['rounded-[14px]', 'rounded-t-[.9rem]', 'rounded-2xl'])
  assert.deepEqual('color: #fff; background: rgba(0, 0, 0, .1); fill: hsl(var(--console-ink))'.match(LITERAL_COLOR), ['#fff', 'rgba('])
})

test('components name colours by role, not by Tailwind palette step', () => {
  assert.deepEqual(offences(tsx, PALETTE, {
    // Group owner (gold) and admin (blue) marks in the chat composer: the chat has its own look.
    'pages/endpoint-detail/ComposerMentionPopover.tsx': ['text-amber-500', 'text-sky-500'],
  }), [])
})

test('components do not write literal colours or radii', () => {
  assert.deepEqual(offences(tsx, LITERAL_COLOR, {
    // The terminal is dark in both themes, like its xterm theme.
    'pages/ops/terminal.tsx': ['#0f1115', '#e6e6e6'],
    // Canvas backgrounds and the outline inside the sandboxed preview frame, where no token exists.
    'pages/introspection/GalleryPreview.tsx': ['#09090b', '#f8fafc', '#cbd5e1', 'rgba('],
  }), [])
  assert.deepEqual(offences(tsx, RADIUS_CLASS), [])
})

test('stylesheets read colour tokens', () => {
  const own = css.filter(path => ![
    'im-workspace.css', // chat workspace: its own look
    'markdown-content.css', // code blocks are dark in both themes, with their own syntax colours
    'pages/files/github-dark-scoped.css', 'pages/files/code-highlight.css', // syntax highlighting themes
  ].includes(path))
  assert.deepEqual(offences(own, LITERAL_COLOR, {
    'design-system.css': ['#0000'], // transparent stop of an empty ring shadow
    // QR codes need dark modules on white in both themes, or phones cannot scan them.
    'pages/resource-pages.css': ['hsl(0 0% 100%)'],
    'pages/scope/scope-pages.css': ['hsl(0 0% 100%)'],
    'pages/scope/login-flow.css': ['hsl(0 0% 100%)', 'hsl(222 20% 40%)', 'hsl(222 30% 14%)', 'hsl(222 30% 10%)'],
  }), [])
})
