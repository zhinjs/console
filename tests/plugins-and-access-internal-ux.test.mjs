import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { IAM_RPC, KNOWN_AUDIT_ACTIONS, auditActionLabel } from '../console-ui/src/pages/access/access-model.mjs'
import { plainPluginStatus } from '../console-ui/src/pages/plugin-management-model.mjs'
import { translate } from './locale-fixture.mjs'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const tZh = (msg, vals) => translate('zh-CN', msg, vals)
const tEn = (msg, vals) => translate('en', msg, vals)

test('auditActionLabel maps common audit action codes to readable Chinese and English labels', () => {
  const cases = [
    ['auth.login', '登录控制台', 'Sign in to Console'],
    ['auth.logout', '退出登录', 'Sign out'],
    ['auth.password', '修改密码', 'Change password'],
    ['iam.tokens.create', '创建 API 令牌', 'Create API token'],
    ['iam.tokens.revoke', '吊销 API 令牌', 'Revoke API token'],
    ['iam.users.create', '创建用户', 'Create user'],
    ['iam.users.delete', '删除用户', 'Delete user'],
    ['iam.users.custom-op', '用户管理', 'User management'],
    ['iam.roles.update', '修改角色权限', 'Update role permissions'],
    ['iam.roles.custom-op', '角色管理', 'Role management'],
    ['iam.bindings.set', '更新用户角色', 'Update user roles'],
    ['config.write', '修改配置', 'Update configuration'],
    ['config.custom-section', '配置变更', 'Configuration change'],
  ]
  for (const [code, zh, en] of cases) {
    assert.equal(auditActionLabel(code, tZh), zh, `${code} zh-CN`)
    assert.equal(auditActionLabel(code, tEn), en, `${code} en`)
  }
  assert.equal(auditActionLabel('unknown.custom.action', tZh), null)
  assert.equal(auditActionLabel('', tZh), null)
})

// The Host audits Console RPCs as `rpc:<type>` and the token HTTP routes as `auth.tokens.*`
// (zhinjs/zhin gateway-console.ts, console-rpc.ts, instance rpc-route.ts, iam/routes.ts).
test('auditActionLabel reads the rpc:-prefixed and auth.tokens.* codes the Host writes', () => {
  const cases = [
    ['rpc:iam.users.create', '创建用户', 'Create user'],
    ['rpc:iam.users.reset-password', '重置用户密码', 'Reset user password'],
    ['rpc:iam.roles.update', '修改角色权限', 'Update role permissions'],
    ['rpc:iam.bindings.set', '更新用户角色', 'Update user roles'],
    ['rpc:iam.tokens.revoke', '吊销 API 令牌', 'Revoke API token'],
    ['rpc:iam.users.custom-op', '用户管理', 'User management'],
    ['iam.users.resetPassword', '重置用户密码', 'Reset user password'],
    ['auth.tokens.create', '创建 API 令牌', 'Create API token'],
    ['auth.tokens.revoke', '吊销 API 令牌', 'Revoke API token'],
    ['rpc:config:patch', '配置变更', 'Configuration change'],
    ['rpc:config:replace-source', '配置变更', 'Configuration change'],
    ['rpc:config:get-source', '读取配置', 'Read configuration'],
    ['rpc:config:get-project', '读取配置', 'Read configuration'],
    ['rpc:config:get', '读取配置', 'Read configuration'],
    ['rpc:config:explain', '读取配置', 'Read configuration'],
    ['iam.users.enable', '停用/启用用户', 'Disable/enable user'],
  ]
  for (const [code, zh, en] of cases) {
    assert.equal(auditActionLabel(code, tZh), zh, `${code} zh-CN`)
    assert.equal(auditActionLabel(code, tEn), en, `${code} en`)
  }
  assert.equal(auditActionLabel('rpc:', tZh), null)
  assert.equal(auditActionLabel('rpc:plugin:unknown-op', tZh), null)
})

test('audit filter suggestions are the exact action codes the Host writes', () => {
  assert.ok(KNOWN_AUDIT_ACTIONS.includes('rpc:iam.users.create'))
  assert.ok(KNOWN_AUDIT_ACTIONS.includes('auth.tokens.create'))
  assert.ok(KNOWN_AUDIT_ACTIONS.includes('auth.login'))
  for (const type of Object.values(IAM_RPC)) {
    assert.ok(KNOWN_AUDIT_ACTIONS.includes(`rpc:${type}`), `rpc:${type}`)
    assert.ok(!KNOWN_AUDIT_ACTIONS.includes(type), `bare ${type} is never written for Console calls`)
  }
  for (const action of KNOWN_AUDIT_ACTIONS) assert.notEqual(auditActionLabel(action, tZh), null, action)
  const page = read('console-ui/src/pages/access/audit.tsx')
  assert.match(page, /KNOWN_AUDIT_ACTIONS/)
  assert.doesNotMatch(page, /\.\.\.Object\.values\(IAM_RPC\)/)
})

test('plainPluginStatus maps runtime management state into plain status and actionable fix', () => {
  const base = {
    packageName: '@zhin.js/plugin-demo',
    instanceKey: 'demo',
    installed: true,
    plugin: true,
    declared: true,
    version: '1.0.0',
    revision: 'r1',
    projectRevision: 'p1',
    status: 'enabled',
    dependencies: 'passed',
    validation: { valid: true, errors: [], missingEnv: [] },
    generation: 2,
    published: true,
    readiness: 'ready',
    restartRequired: false,
    disabled: false,
    issues: [],
    verification: 'available',
  }

  assert.equal(plainPluginStatus(null).kind, 'unknown')
  assert.equal(plainPluginStatus(base).kind, 'healthy')
  assert.equal(plainPluginStatus(base).label, '运行正常')
  assert.equal(plainPluginStatus(base).fix, null)
  assert.equal(plainPluginStatus(base, 'en').label, 'Healthy')

  const missingEnv = plainPluginStatus({ ...base, status: 'missing-config', validation: { valid: false, errors: [], missingEnv: ['BOT_TOKEN'] } })
  assert.equal(missingEnv.kind, 'attention')
  assert.equal(missingEnv.label, '需要处理')
  assert.equal(missingEnv.fix, 'env')

  const pendingRestart = plainPluginStatus({ ...base, status: 'pending-restart', restartRequired: true })
  assert.equal(pendingRestart.kind, 'attention')
  assert.equal(pendingRestart.fix, 'apply')

  const disabled = plainPluginStatus({ ...base, disabled: true })
  assert.equal(disabled.kind, 'inactive')
  assert.equal(disabled.label, '未启用')
  assert.equal(disabled.fix, 'configure')

  const undeclared = plainPluginStatus({ ...base, declared: false, status: 'installed' })
  assert.equal(undeclared.kind, 'inactive')
  assert.equal(undeclared.fix, 'declare')
})

test('Plugin Center toolbar is streamlined to status pills, search, and compact 更多筛选 popover', () => {
  const plugins = read('console-ui/src/pages/plugins.tsx')
  assert.match(plugins, /label: '全部'/)
  assert.match(plugins, /label: '运行中'/)
  assert.match(plugins, /label: '需处理'/)
  assert.match(plugins, /label: '未启用'/)
  assert.match(plugins, /<Popover>[\s\S]*更多筛选[\s\S]*<PopoverContent/)
  assert.match(plugins, /developerMode \? <Button variant="text" size="sm" asChild><Link to=\{CONSOLE_PATHS\.introspection\}/)
})

test('PluginManagementSummary and plugin-detail gate runtime diagnostics strictly behind developerMode', () => {
  const summary = read('console-ui/src/pages/PluginManagementSummary.tsx')
  assert.match(summary, /useDeveloperMode\(\)/)
  assert.match(summary, /plainPluginStatus\(state, i18n\.locale\)/)
  assert.match(summary, /\{developerMode \? \(\s*<Disclosure[\s\S]*summary=\{i18n\.t\('开发者诊断'\)\}/)
  assert.doesNotMatch(summary, /amber-500|amber-700/, 'no hardcoded Tailwind color scale in PluginManagementSummary')

  const detail = read('console-ui/src/pages/plugin-detail.tsx')
  assert.match(detail, /useDeveloperMode\(\)/)
  assert.match(detail, /\{developerMode && \([\s\S]*<Disclosure[\s\S]*summary=\{i18n\.t\("开发者诊断"\)\}/)
  assert.match(detail, /原始权限目录（read \/ operate \/ manage）/)
  assert.match(detail, /developerMode \? <Button size="sm" variant="secondary" asChild><Link to=\{`\$\{CONSOLE_PATHS\.introspection\}/)
  assert.match(detail, /developerMode && tab \? <Link/)
})

test('Access Audit uses plain action labels and moves raw JSON detail out of table cells into SlideOverDrawer', () => {
  const audit = read('console-ui/src/pages/access/audit.tsx')
  assert.match(audit, /auditActionLabel\(entry\.action, i18n\.t\)/)
  assert.match(audit, /developerMode \? <span className="text-xs"><InlineCode>\{entry\.action\}<\/InlineCode><\/span> : null/)
  assert.doesNotMatch(audit, /<pre[^>]*>\{JSON\.stringify\(entry\.detail/, 'raw JSON pre must not live inside table cells')
  assert.match(audit, /<SlideOverDrawer[\s\S]*<JsonBlock value=\{selectedEntry\.detail\} \/>/)
})

test('Access Users & BindingsEditor keep simple roles primary and tuck scoped bindings under 按范围限制权限（高级）', () => {
  const components = read('console-ui/src/pages/access/access-components.tsx')
  assert.match(components, /<Disclosure[\s\S]*summary=\{i18n\.t\("按范围限制权限（高级）"\)\}/)
  assert.match(components, /添加角色/)
  assert.match(components, /developerMode \? i18n\.t\('账号数据库未就绪'\) : i18n\.t\('账号服务暂不可用'\)/)
  assert.match(components, /developerMode[\s\S]*\.zhin\/gateway\.db[\s\S]*当前无法读取账号与权限信息/)
})

test('Account page removes gateway-storage jargon in normal mode and shows it only in developerMode', () => {
  const account = read('console-ui/src/pages/account/index.tsx')
  assert.match(account, /useDeveloperMode\(\)/)
  assert.match(account, /developerMode[\s\S]*由网关保存，实例离线可改[\s\S]*管理你的账号信息、登录密码与 API 令牌。/)
})
