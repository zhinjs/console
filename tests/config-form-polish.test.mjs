import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { formatSchemaFieldPresentation, secondsFieldTitle } from '../console-ui/src/components/PluginConfigForm/schema-model.mjs'

const ROOT = new URL('..', import.meta.url).pathname
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8')

test('formatSchemaFieldPresentation derives crisp Chinese titles and hides raw camelCase keys in normal mode', () => {
  const at = formatSchemaFieldPresentation('respondToAt', { type: 'boolean', default: true, description: '是否响应 @ 机器人（默认 true）' }, false)
  assert.equal(at.title, '响应 @ 机器人')
  assert.equal(at.description, undefined)
  assert.equal(at.codeKey, undefined)
  assert.equal(at.keyHint, 'respondToAt')

  const atDev = formatSchemaFieldPresentation('respondToAt', { type: 'boolean', default: true, description: '是否响应 @ 机器人（默认 true）' }, true)
  assert.equal(atDev.title, '响应 @ 机器人')
  assert.equal(atDev.codeKey, 'respondToAt')

  const timeout = formatSchemaFieldPresentation('timeout', { type: 'number', default: 60000, description: '超时时间（毫秒，默认 60000）' }, false)
  assert.equal(timeout.title, '超时时间')
  assert.equal(timeout.description, '毫秒')

  const thinking = formatSchemaFieldPresentation('thinkingMessage', { type: 'string', description: '思考提示消息（可选，留空不发送）' }, false)
  assert.equal(thinking.title, '思考提示消息')
  assert.equal(thinking.description, '可选，留空不发送')

  const access = formatSchemaFieldPresentation('access', { type: 'object', description: '访问控制。决定哪些用户或群聊可以使用机器人。' }, false)
  assert.equal(access.title, '访问控制')
  assert.equal(access.description, '决定哪些用户或群聊可以使用机器人。')

  const explicit = formatSchemaFieldPresentation('port', { type: 'number', title: '服务端口', description: '服务端口。' }, false)
  assert.equal(explicit.title, '服务端口')
  assert.equal(explicit.description, undefined)

  const bare = formatSchemaFieldPresentation('token', { type: 'string' }, true)
  assert.equal(bare.title, 'token')
  assert.equal(bare.codeKey, undefined)
})

test('an English-only title is used after the schema text, before the raw key', () => {
  const title = field => formatSchemaFieldPresentation('cooldownMs', { type: 'number', ...field }).title
  const en = { title: 'Cooldown', description: 'Minimum interval' }
  assert.equal(title({ 'x-i18n': { en } }), 'Cooldown')
  assert.equal(title({ description: '冷却时间', 'x-i18n': { en } }), '冷却时间')
  assert.equal(title({ description: 'Minimum interval', 'x-i18n': { en } }), 'Cooldown')
  assert.equal(title({ title: '冷却', 'x-i18n': { en } }), '冷却')
})

test('a field typed in seconds drops the millisecond unit from its title', () => {
  assert.equal(secondsFieldTitle('请求超时（毫秒）'), '请求超时')
  assert.equal(secondsFieldTitle('Request timeout (ms)'), 'Request timeout')
  assert.equal(secondsFieldTitle('冷却时间（秒）'), '冷却时间（秒）')
})

test('SchemaFieldEditor avoids .console-field input box collision and removes wireframe clutter', () => {
  const editor = read('console-ui/src/components/PluginConfigForm/SchemaFieldEditor.tsx')
  assert.doesNotMatch(editor, /className="console-field(?:\s|")/)
  assert.match(editor, /className="console-config-field is-boolean"/)
  assert.match(editor, /className="console-config-field"/)
  assert.doesNotMatch(editor, /添加对象配置/)
  assert.match(editor, /i18n\.t\("配置此项"\)/)
  assert.doesNotMatch(editor, /space-y-3 border-l pl-3/)
  assert.match(editor, /const meta = developerMode \?/)
})

test('ConfigurationLiveStatus uses clean ghost/secondary button variants without outline borders', () => {
  const status = read('console-ui/src/components/PluginConfigForm/ConfigurationLiveStatus.tsx')
  assert.doesNotMatch(status, /<Button[^>]*variant="outline"/)
  assert.match(status, /variant="ghost"[^>]*onClick=\{onRefresh\}/)
  assert.match(status, /variant=\{synced \? 'ghost' : 'secondary'\}/)
})

test('settings.css defines borderless config cells and soft-surface nested groups with ADR 0063 tokens', () => {
  const css = read('console-ui/src/settings.css')
  assert.match(css, /\.console-config-cell,\s*\.console-config-cell:first-child,\s*\.console-config-cell:last-child\s*\{[^}]*border:\s*none;[^}]*padding:\s*0;/s)
  assert.match(css, /\.console-field-group\s*\{[^}]*border:\s*none;[^}]*background:\s*hsl\(var\(--console-sunken\)\);/s)
  assert.match(css, /\.console-field-group-body\s*\{[^}]*border-left:\s*none;/s)
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/)
})
