// docs/DESIGN.md §1: pages name colours by role and radii by step, so they stay on the shell's material.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

const root = new URL('../console-ui/src/', import.meta.url)
const files = readdirSync(root, { recursive: true }).map(path => String(path).replaceAll('\\', '/')).sort()
const read = path => readFileSync(new URL(path, root), 'utf8')
const withoutComments = source => source.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' '))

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
const UTILITY = '(?:bg|text|border(?:-[trblxy])?|ring|from|via|to|divide|fill|stroke|outline|decoration|shadow|accent)'
const HUES = 'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone'
const PALETTE = new RegExp(`\\b${UTILITY}-(?:(?:${HUES})-\\d{2,3}|(?:white|black)(?![\\w-]))`, 'g')
const LITERAL_CLASS = new RegExp(`\\b${UTILITY}-\\[(?:#|rgb|hsla?\\(\\d)[^\\]]*\\]`, 'g')
const RADIUS_CLASS = /\brounded(?:-[a-z]{1,2})?-\[\d[^\]]*\]/g
const LITERAL_COLOR = /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(\s*\d[^)]*\)/gi

test('the scan covers the Console sources and catches what it is for', () => {
  assert.ok(tsx.length > 100 && css.length > 20)
  assert.deepEqual('bg-rose-500/12 text-white bg-white/45 text-ink'.match(PALETTE), ['bg-rose-500', 'text-white', 'bg-white'])
  assert.deepEqual('bg-[#0f1115] bg-[hsl(var(--console-surface))]'.match(LITERAL_CLASS), ['bg-[#0f1115]'])
  assert.deepEqual('rounded-[14px] rounded-t-[15px] rounded-[var(--console-card-radius)]'.match(RADIUS_CLASS), ['rounded-[14px]', 'rounded-t-[15px]'])
  assert.deepEqual('color: #fff; background: rgba(0, 0, 0, .1); fill: hsl(var(--console-ink))'.match(LITERAL_COLOR), ['#fff', 'rgba('])
})

test('components name colours by role, not by Tailwind palette step', () => {
  assert.deepEqual(offences(tsx, PALETTE, {
    // Group owner (gold) and admin (blue) marks in the chat composer: the chat has its own look.
    'pages/endpoint-detail/ComposerMentionPopover.tsx': ['text-amber-500', 'text-sky-500'],
  }), [])
})

test('components do not write literal colours or radii in classes', () => {
  assert.deepEqual(offences(tsx, LITERAL_CLASS, {
    // The terminal is dark in both themes, like its xterm theme.
    'pages/ops/terminal.tsx': ['bg-[#0f1115]'],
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
