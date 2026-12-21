import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { installEnglishCatalog } from '../console-ui/src/i18n/locale.mjs'
import { englishMessages } from '../console-ui/src/i18n/messages.en.mjs'
import { accountChoices } from '../console-ui/src/pages/inference/model.mjs'

installEnglishCatalog(englishMessages)

const view = {
  drivers: [{ owner: 'p\0openai', label: 'OpenAI 兼容' }],
  services: {
    openai: { id: 'openai', label: 'OpenAI', driver: { owner: 'p\0openai' } },
    deepseek: { id: 'deepseek', label: '', driver: { owner: 'p\0openai' } },
  },
  accounts: {
    a1: { id: 'a1', label: '主号', serviceId: 'openai' },
    d1: { id: 'd1', serviceId: 'deepseek' },
    a2: { id: 'a2', label: '备用', serviceId: 'openai' },
    gone: { id: 'gone', label: '旧号', serviceId: 'removed' },
  },
}

test('add-model account choices are grouped by service (服务商)', () => {
  const choices = accountChoices(view)
  assert.deepEqual(choices.map(choice => [choice.value, choice.group]), [
    ['a1', 'OpenAI'],
    ['d1', 'OpenAI 兼容'],
    ['a2', 'OpenAI'],
    ['gone', '其他服务'],
  ])
  assert.equal(accountChoices({ ...view, drivers: [] }).find(choice => choice.value === 'd1').group, 'deepseek', 'a service with no label or driver falls back to its id')
  assert.match(choices[0].keywords, /OpenAI/, 'searching the service name finds its accounts')
  assert.match(choices[0].keywords, /\ba1\b/, 'the account id stays searchable')
  assert.equal(accountChoices(view, 'en')[3].group, 'Other services')
})

test('the add-model dialog picks the account from a grouped, searchable select', async () => {
  const source = await readFile(new URL('../console-ui/src/pages/inference/Profiles.tsx', import.meta.url), 'utf8')
  assert.match(source, /<SearchableSelectField[\s\S]{0,200}onValueChange=\{chooseAccount\}[\s\S]{0,200}accountChoices\(view, i18n\.locale\)/)
})
