import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { applyInventorySort, INVENTORY_SORT_KEYS } from '../console-ui/src/pages/plugin-list-model.mjs'

// #64 `plugins-sort-hidden-mobile`: in card mode (the shared `console` container < 40rem) the table
// header is visually hidden, so 插件 had no visible way to sort, while its sort buttons stayed
// focusable inside the 1px header. The card mode now has its own 「排序」 control on the same `?sort=&dir=`
// parameters, and the header buttons leave the tab order there. The shared Table styles are untouched (#125).
const page = readFileSync(new URL('../console-ui/src/pages/plugins.tsx', import.meta.url), 'utf8')

test('one place writes ?sort=&dir= (name ascending is the default and leaves the URL clean)', () => {
  assert.deepEqual([...INVENTORY_SORT_KEYS], ['name', 'type', 'source', 'version', 'status'])
  assert.equal(applyInventorySort(new URLSearchParams('q=x&sort=status&dir=desc'), 'name', 'asc').toString(), 'q=x')
  assert.equal(applyInventorySort(new URLSearchParams('q=x'), 'version', 'desc').toString(), 'q=x&sort=version&dir=desc')
  assert.equal(applyInventorySort(new URLSearchParams(), 'name', 'desc').toString(), 'sort=name&dir=desc')
})

test('catalog toolbar provides a shared sort field select and direction toggle on ?sort=&dir=', () => {
  const control = page.slice(page.indexOf('console-plugin-catalog-sort'), page.indexOf('console-plugin-catalog-sort') + 1200)
  assert.match(control, /<SelectField/u)
  assert.match(control, /aria-label=\{i18n\.t\("排序字段"\)\}/u)
  assert.match(control, /setSortTo\(sortKey, sortDirection === 'asc' \? 'desc' : 'asc'\)/u, 'the direction toggles on the same parameters')
  assert.match(control, /i18n\.t\("升序"\)/u)
  assert.doesNotMatch(control, /aria-pressed/u, 'the label already says the direction')
  assert.doesNotMatch(page, /next\.set\('sort'/u, 'the URL is written by applyInventorySort only')
})

test('plugins catalog uses responsive card items and slide-over drawer instead of a hidden-header table', () => {
  assert.match(page, /console-plugin-catalog-list/u)
  assert.match(page, /<SlideOverDrawer/u)
  assert.doesNotMatch(page, /<Table\b/u)
})
