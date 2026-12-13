import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// form-labels-not-associated: in these forms the visible <label> was an empty sibling of its control — no
// htmlFor, not wrapping it — so screen readers announced the field by its placeholder only and clicking the
// label text did not focus the field. Every <label> here must now name a control: htmlFor pointing at a
// control's id, an id that a control references with aria-labelledby, or wrapping the control itself.
const FILES = [
  'console-ui/src/pages/schedules.tsx',
  'console-ui/src/pages/cron.tsx',
  'console-ui/src/pages/database/kv-bucket-view.tsx',
]
const CONTROL = /<(input|Input|textarea|Textarea|select|SelectField|Switch|Checkbox)\b/

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
// A value is a template literal in braces ({`${fieldId}-x`}), another braced expression, or a quoted string.
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}=(\\{\`[^\`]*\`\\}|\\{[^}]*\\}|"[^"]*")`))?.[1]
const count = (source, text) => source.split(text).length - 1

function labels(source) {
  const out = []
  const open = /<label\b[^>]*>/g
  let match
  while ((match = open.exec(source))) {
    const end = source.indexOf('</label>', open.lastIndex)
    const line = source.slice(0, match.index).split('\n').length
    out.push({ tag: match[0], body: source.slice(open.lastIndex, end), line })
  }
  return out
}

for (const path of FILES) {
  test(`every <label> in ${path} names a control`, () => {
    const source = read(path)
    const found = labels(source)
    assert.ok(found.length > 0, `${path} has no <label> left to check`)
    for (const { tag, body, line } of found) {
      const htmlFor = attr(tag, 'htmlFor')
      const id = attr(tag, 'id')
      if (htmlFor) {
        assert.equal(count(source, ` id=${htmlFor}`), 1, `${path}:${line} htmlFor=${htmlFor} must point at exactly one control id`)
      } else if (id) {
        assert.equal(count(source, ` id=${id}`), 1, `${path}:${line} label id=${id} is not unique`)
        assert.ok(source.includes(`aria-labelledby=${id}`), `${path}:${line} label id=${id} is referenced by no aria-labelledby`)
      } else {
        assert.match(body, CONTROL, `${path}:${line} <label> has no htmlFor, no referenced id and wraps no control`)
      }
    }
  })
}

test('schedule editor headings over a set of controls label that set as a group', () => {
  const source = read('console-ui/src/pages/schedules.tsx')
  for (const [key, text] of [['mode', '执行模式'], ['tools', '可用工具（可选）'], ['account', '投递账号']]) {
    const heading = new RegExp(`<span id=\\{\`\\$\\{fieldId\\}-${key}\`\\} [^>]*>\\{i18n\\.t\\("${text}"\\)\\}</span>`)
    assert.match(source, heading, `「${text}」 heading carries an id`)
    assert.match(source, new RegExp(`role="(radio)?group" aria-labelledby=\\{\`\\$\\{fieldId\\}-${key}\`\\}`), `「${text}」 group is labelled by its heading`)
  }
})
