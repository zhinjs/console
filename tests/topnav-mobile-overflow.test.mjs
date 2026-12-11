import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import postcss from 'postcss'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const shell = read('console-ui/src/shell.css')
const layout = read('console-ui/src/layouts/dashboard.tsx')
const commandCenter = read('console-ui/src/components/ConsoleCommandCenter.tsx')

/** The body of the first `@media <query>` block, brace-matched. */
function mediaBlock(css, query) {
  const start = css.indexOf(`@media ${query}`)
  assert.ok(start >= 0, `missing @media ${query}`)
  let depth = 0
  for (let index = css.indexOf('{', start); index < css.length; index++) {
    if (css[index] === '{') depth++
    else if (css[index] === '}' && --depth === 0) return css.slice(start, index + 1)
  }
  throw new Error('unbalanced media block')
}

const rule = (block, selector) => {
  const match = block.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`))
  return match?.[1] ?? ''
}

test('phone top bar: hamburger, breadcrumb, compact search and actions fit in one row without overflow', () => {
  const phone = mediaBlock(shell, '(width < 48rem)')
  assert.match(rule(phone, '.console-topbar'), /padding:\s*0 var\(--console-space-2\);\s*gap:\s*var\(--console-space-1\)/)
  assert.match(rule(phone, '.console-topbar-location'), /flex:\s*1 1 auto;\s*min-width:\s*0/)
  assert.match(rule(phone, '.console-topbar-search'), /flex:\s*0 0 2rem;\s*min-width:\s*0/)
  assert.match(rule(phone, '.console-sidebar.is-mobile .console-nav-item'), /min-height:\s*var\(--console-touch-target\)/)
  assert.match(layout, /mobileMenuButtonRef/)
  assert.match(commandCenter, /className="console-command-trigger max-md:min-h-0"/)
})

test('the language picker is not in the top bar directly; it stays reachable in the account menu and command center', () => {
  assert.doesNotMatch(layout.slice(layout.indexOf('<header'), layout.indexOf('</header>')), /LanguageSelect/)
  assert.doesNotMatch(shell, /@media \(max-width: 380px\)/, 'the old 380px breakpoint left 390px phones overflowing')
  assert.match(read('console-ui/src/components/UserMenu.tsx'), /界面语言/)
  assert.match(commandCenter, /切换界面语言/)
})

test('phones and desktop reserve --zc-log-panel-reserve on <html>, .console-main, and toast containers', () => {
  const sources = {
    shell: postcss.parse(shell),
    toast: postcss.parse(read('console-ui/src/components/toast.css')),
    library: postcss.parse(read('node_modules/@zhin.js/console-ui/dist/styles.css')),
  }
  const reads = (root, selector, prop) => {
    let value
    root.walkRules(rule => { if (rule.selector === selector) rule.walkDecls(prop, d => { value = d.value }) })
    return value ?? ''
  }
  assert.match(reads(sources.shell, 'html:has(.console-app-shell)', 'scroll-padding-bottom'), /var\(--zc-log-panel-reserve, 0px\)/)
  assert.match(reads(sources.shell, '.console-main', 'padding-bottom'), /var\(--zc-log-panel-reserve, 0px\)/)
  assert.match(reads(sources.toast, '.console-notice-stack', 'bottom'), /var\(--zc-log-panel-reserve, 0px\)/)
  assert.match(libraryDecl(sources.library, '.console-toaster', 'inset'), /^auto 0 1\.5rem 0$/)
  assert.equal(reads(sources.toast, '.console-toaster[data-slot="toaster"]', 'bottom'), 'calc(1.5rem + var(--zc-log-panel-reserve, 0px) + var(--zc-tabbar-reserve, 0px))')
})

function libraryDecl(root, selector, prop) {
  let value
  root.walkRules(rule => { if (rule.selector === selector) rule.walkDecls(prop, d => { value = d.value }) })
  assert.ok(value, `library ${selector} { ${prop} }`)
  return value
}
