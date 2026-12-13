import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { translate } from '../console-ui/src/i18n/locale.mjs'
import { englishMessages } from '../console-ui/src/i18n/messages.en.mjs'

// #64 `unlabeled-form-controls`: three controls had no label, aria-label or aria-labelledby, so a
// screen reader announced only 「滑块」/「编辑框」. Each now carries an i18n aria-label with English.
const read = path => readFileSync(new URL(`../console-ui/src/pages/${path}`, import.meta.url), 'utf8')
const CJK = /[一-鿿]/u

/** The JSX opening tag that contains `marker`, from its `<tag` to the closing `/>`. */
function openingTag(source, tag, marker) {
  const at = source.indexOf(marker)
  assert.ok(at >= 0, `marker ${marker} found`)
  const start = source.lastIndexOf(`<${tag}`, at)
  const end = source.indexOf('/>', at)
  assert.ok(start >= 0 && end > at, `<${tag}> around ${marker} found`)
  return source.slice(start, end)
}

function labelsOf(tag) {
  return [...tag.matchAll(/i18n\.t\("([^"]+)"/g)].map(match => match[1])
}

function assertEnglish(messages) {
  for (const message of messages) {
    assert.ok(Object.hasOwn(englishMessages, message), `English for ${message}`)
    assert.equal(translate('en', message, ['0:05', '1:00']).match(CJK), null)
  }
}

test('the voice-message progress slider has an accessible name and reads the current time', () => {
  const tag = openingTag(read('endpoint-detail/MessageBody.tsx'), 'input', 'className="im-audio-range"')
  assert.match(tag, /aria-label=\{i18n\.t\("播放进度"\)\}/)
  // The total is read only when the audio reports a real duration (streams without metadata say 0/NaN/Infinity).
  const valueText = tag.slice(tag.indexOf('aria-valuetext='), tag.indexOf('onChange='))
  assert.match(valueText, /Number\.isFinite\(duration\) && duration > 0/)
  assert.deepEqual(labelsOf(valueText), ['已播放 {0}，共 {1}', '已播放 {0}'])
  assertEnglish(['播放进度', '已播放 {0}，共 {1}', '已播放 {0}'])
  assert.equal(translate('en', '已播放 {0}，共 {1}', ['0:05', '1:00']), '0:05 of 1:00')
})

test('the media URL input is named after the media kind being inserted', () => {
  const tag = openingTag(read('endpoint-detail/index.tsx'), 'Input', 'className="im-media-input')
  const label = tag.slice(tag.indexOf('aria-label='), tag.indexOf('placeholder='))
  assert.ok(label.startsWith('aria-label='), 'aria-label precedes placeholder')
  assert.deepEqual(labelsOf(label), ['图片地址', '视频地址', '音频地址'])
  assert.match(label, /mediaPanel === 'image'[\s\S]*mediaPanel === 'video'/)
  assertEnglish(labelsOf(label))
})

test('the document dialog JSON textarea has an accessible name', () => {
  const tag = openingTag(read('database/document-collection-view.tsx'), 'textarea', 'value={jsonText}')
  assert.match(tag, /aria-label=\{i18n\.t\("文档 JSON"\)\}/)
  assertEnglish(['文档 JSON'])
})
