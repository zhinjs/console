import { resolveConsoleHttpPermission } from '@zhin.js/console'
import { translate, localizeSchemaField } from '../i18n/locale.mjs'
import { formatSchemaFieldPresentation } from '../components/PluginConfigForm/schema-model.mjs'
import { validDiagnosticConversation } from './endpoint-detail/message-diagnostics.mjs'
const string = value => typeof value === 'string' && value.length > 0
const states = new Set(['scheduled', 'paused', 'running', 'unknown', 'succeeded', 'failed', 'cancelled'])
const actions = new Set(['pause', 'resume', 'cancel', 'update'])
export const TASK_STATE_LABELS = Object.freeze({ scheduled: '等待执行', paused: '已暂停', running: '执行中', unknown: '结果不确定', succeeded: '已完成', failed: '执行失败', cancelled: '已取消' })
export const TASK_ACTION_LABELS = Object.freeze({ pause: '暂停', resume: '恢复', cancel: '取消', update: '修改' })
const object = value => !!value && typeof value === 'object' && !Array.isArray(value)
export function readTaskSnapshot(value, locale = 'zh-CN') {
  if (!object(value) || !string(value.revision) || !Array.isArray(value.tasks) || !Array.isArray(value.receipts)) throw new Error(translate(locale, "任务快照格式无效，未显示可能不完整的任务。"))
  const ids = new Set()
  const tasks = value.tasks.map(task => {
    if (!object(task) || !string(task.id) || ids.has(task.id) || task.ownership !== 'administrator' || !string(task.title)
      || !validDiagnosticConversation(task.target) || !states.has(task.state) || !Number.isFinite(task.createdAt)
      || task.nextRunAt !== undefined && !Number.isFinite(task.nextRunAt) || task.lastRunAt !== undefined && !Number.isFinite(task.lastRunAt)
      || task.timezone !== undefined && typeof task.timezone !== 'string' || task.detail !== undefined && typeof task.detail !== 'string'
      || !object(task.parameters) || !Array.isArray(task.actions) || !task.actions.every(action => actions.has(action))) throw new Error(translate(locale, "管理员任务字段或目标无效，未与聊天用户任务混合。"))
    ids.add(task.id)
    return { ...task, actions: [...new Set(task.actions)] }
  })
  const requestIds = new Set()
  const receipts = value.receipts.map(receipt => {
    if (!object(receipt) || !string(receipt.requestId) || requestIds.has(receipt.requestId) || !string(receipt.taskId) || !['create', ...actions].includes(receipt.operation)) throw new Error(translate(locale, "任务操作确认格式无效。"))
    requestIds.add(receipt.requestId)
    return { requestId: receipt.requestId, taskId: receipt.taskId, operation: receipt.operation }
  })
  return { revision: value.revision, tasks, receipts }
}
export function readTaskProviders(body, locale = 'zh-CN') {
  if (body?.success !== true || !Number.isSafeInteger(body.data?.generation) || body.data.generation < 0 || !Array.isArray(body.data.providers)) throw new Error(translate(locale, "任务提供方响应格式无效。"))
  const owners = new Set()
  return { generation: body.data.generation, providers: body.data.providers.map(provider => {
    if (!object(provider) || !string(provider.owner) || owners.has(provider.owner) || !string(provider.title) || typeof provider.description !== 'string'
      || !object(provider.schema) || !Array.isArray(provider.effects) || !provider.effects.every(effect => typeof effect === 'string')
      || provider.packageName !== undefined && provider.packageName !== null && !string(provider.packageName)) throw new Error(translate(locale, "任务提供方字段无效。"))
    owners.add(provider.owner)
    return { ...provider, ...readTaskSnapshot(provider, locale) }
  }) }
}
export function readTaskMutation(body, locale = 'zh-CN') {
  const parsed = readTaskProviders({ success: body?.success, data: { generation: body?.data?.generation, providers: [body?.data?.provider] } }, locale)
  return { generation: parsed.generation, provider: parsed.providers[0] }
}
export function taskBusinessError(body) {
  return body?.success === false && ['invalid_input', 'conflict', 'not_found', 'unsupported', 'forbidden'].includes(body.code)
    && typeof body.error === 'string' && body.error.length > 0 && body.error.length <= 1000 ? body.error : undefined
}
export function readTaskUseCases(body, locale = 'zh-CN') {
  if (body?.success !== true || !Array.isArray(body.data)) throw new Error(translate(locale, "用途目录格式无效。"))
  return body.data.map(item => {
    if (!object(item) || !['id', 'title', 'summary', 'packageName', 'mode'].every(key => string(item[key]))
      || !Array.isArray(item.steps) || !item.steps.every(string) || !Array.isArray(item.limitations) || !item.limitations.every(string)) throw new Error(translate(locale, "用途目录字段无效。"))
    return { id: item.id, title: item.title, summary: item.summary, packageName: item.packageName, mode: item.mode, steps: [...item.steps], limitations: [...item.limitations] }
  })
}
export function reconcileTaskMutation(catalog, pending) {
  const provider = catalog.providers.find(item => item.owner === pending.owner)
  const receipt = provider?.receipts.find(item => item.requestId === pending.requestId && item.operation === pending.operation)
  return receipt ? { receipt, task: provider.tasks.find(item => item.id === receipt.taskId) } : undefined
}
export function readPendingTask(value) {
  if (!object(value) || !['owner', 'requestId', 'operation', 'host', 'scope'].every(key => string(value[key])) || !Number.isSafeInteger(value.generation)
    || !['create', ...actions].includes(value.operation)) return undefined
  return { owner: value.owner, requestId: value.requestId, operation: value.operation, generation: value.generation, host: value.host, scope: value.scope }
}
/** This adapter edits primitive JSON Schema fields; it is not a configuration transaction. */
export function taskParameterFields(schema, locale = 'zh-CN') {
  const unsupported = ['$ref', 'anyOf', 'oneOf', 'allOf', 'not', 'if', 'then', 'else', 'dependentSchemas', 'patternProperties', 'prefixItems']
  if (!object(schema) || schema.type !== 'object' || !object(schema.properties) || unsupported.some(key => key in schema)
    || schema.additionalProperties !== undefined && schema.additionalProperties !== false) return { fields: {}, unsupported: translate(locale, "此任务使用复杂参数 Schema，当前工作台无法完整编辑；请使用提供方的正式入口。") }
  const fields = {}
  for (const [key, original] of Object.entries(schema.properties)) {
    const value = localizeSchemaField(original, locale)
    if (!object(value) || !['string', 'integer', 'number', 'boolean'].includes(value.type) || unsupported.some(name => name in value)
      || value.enum !== undefined && (!Array.isArray(value.enum) || !value.enum.every(item => ['string', 'number', 'boolean'].includes(typeof item)))) return { fields: {}, unsupported: translate(locale, "此任务包含尚不支持的嵌套或复合字段，表单未部分保存。") }
    Object.defineProperty(fields, key, { enumerable: true, value: { ...value, key: formatSchemaFieldPresentation(key, value).title,
      required: Array.isArray(schema.required) && schema.required.includes(key), min: value.minimum, max: value.maximum,
      ...(value.type === 'string' && key === 'text' ? { component: 'textarea' } : {}) } })
  }
  return { fields }
}
export function taskDefaults(schema, locale = 'zh-CN') {
  const { fields, unsupported } = taskParameterFields(schema, locale)
  if (unsupported) return {}
  return Object.fromEntries(Object.entries(fields).filter(([, field]) => Object.hasOwn(field, 'default')).map(([key, field]) => [key, structuredClone(field.default)]))
}
export function validateTaskParameters(schema, parameters, locale = 'zh-CN') {
  const { fields, unsupported } = taskParameterFields(schema, locale)
  if (unsupported) return [unsupported]
  const issues = []
  for (const [key, field] of Object.entries(fields)) {
    const value = Object.hasOwn(parameters, key) ? parameters[key] : undefined
    if (value === undefined || value === '') { if (field.required) issues.push(translate(locale, "{0}为必填项", [field.key])); continue }
    const type = field.type
    if (type === 'integer' ? !Number.isSafeInteger(value) : type === 'number' ? typeof value !== 'number' || !Number.isFinite(value) : typeof value !== type) { issues.push(translate(locale, "{0}格式不正确", [field.key])); continue }
    if (typeof value === 'number' && (field.min !== undefined && value < field.min || field.max !== undefined && value > field.max)) issues.push(translate(locale, "{0}超出允许范围", [field.key]))
    if (field.enum && !field.enum.includes(value)) issues.push(translate(locale, "{0}不在允许选项中", [field.key]))
    if (typeof value === 'string' && field.minLength !== undefined && value.length < field.minLength) issues.push(translate(locale, "{0}内容过短", [field.key]))
    if (typeof value === 'string' && field.maxLength !== undefined && value.length > field.maxLength) issues.push(translate(locale, "{0}内容过长", [field.key]))
    if (field.format === 'date-time' && (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/u.test(value) || !Number.isFinite(Date.parse(value)))) issues.push(translate(locale, "{0}须为包含 Z 或 ±hh:mm 的完整 ISO 时间", [field.key]))
  }
  if (schema.additionalProperties === false && Object.keys(parameters).some(key => !Object.hasOwn(fields, key))) issues.push(translate(locale, "参数含当前 Schema 未声明的字段，未静默删除；请核对草稿或明确重新配置。"))
  return issues
}
export function availableTaskActions(task) { return task.actions.filter(action => task.state !== 'unknown' || action === 'cancel') }
export function taskTimeLabel(time, timezone, locale = 'zh-CN') {
  if (time === undefined) return translate(locale, "提供方未返回具体时间，请查看执行规则与任务详情")
  const date = new Date(time)
  if (!Number.isFinite(date.getTime())) return translate(locale, "时间超出可显示范围，请检查任务提供方")
  try { return `${date.toLocaleString(locale, { timeZone: timezone || 'UTC', hour12: false })}（${timezone || 'UTC'}）` }
  catch { return translate(locale, "{0}（提供方时区无效）", [date.toISOString()]) }
}
export function taskDateTimeLabel(value, timezone, locale = 'zh-CN') {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return String(value ?? translate(locale, "未设置"))
  if (timezone) {
    try { return `${new Date(value).toLocaleString(locale, { timeZone: timezone, hour12: false })}（${timezone}）` } catch { /* Preserve the explicit input offset below. */ }
  }
  const parts = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/u)
  return parts ? translate(locale, "{0}年{1}月{2}日 {3}:{4}{5}（{6}）", [parts[1], Number(parts[2]), Number(parts[3]), parts[4], parts[5], parts[6] && parts[6] !== '00' ? `:${parts[6]}` : '', parts[7] === 'Z' ? 'UTC' : `UTC${parts[7]}`]) : value
}
function readableValue(value, locale = 'zh-CN') {
  if (value === null) return translate(locale, "空值")
  if (value === undefined) return translate(locale, "未设置")
  if (typeof value === 'boolean') return value ? translate(locale, "是") : translate(locale, "否")
  if (Array.isArray(value)) return value.map(item => readableValue(item, locale)).join('、') || translate(locale, "空列表")
  if (typeof value === 'object') return Object.entries(value).map(([key, child]) => `${key}：${readableValue(child, locale)}`).join('；') || translate(locale, "空对象")
  return String(value)
}
export function taskParameterSummary(schema, parameters, timezone, locale = 'zh-CN') {
  return Object.entries(parameters ?? {}).map(([key, value]) => {
    const field = localizeSchemaField(object(schema?.properties?.[key]) ? schema.properties[key] : {}, locale)
    return { key, title: formatSchemaFieldPresentation(key, field).title,
      value: field.format === 'date-time' ? taskDateTimeLabel(value, timezone, locale) : readableValue(value, locale) }
  })
}
export function taskActionDescription(action, locale = 'zh-CN') {
  return ({ create: translate(locale, "确认后保存管理员任务，后续按提供方的执行规则运行。请核对下方外部影响及投递目标；不会发送测试消息。"),
    pause: translate(locale, "确认后请求暂停后续执行；已经开始的投递无法撤回。"),
    resume: translate(locale, "确认后请求恢复调度，后续执行时间以提供方返回为准。不会重试不确定的投递。"),
    cancel: translate(locale, "确认后取消后续执行，无法撤回已经开始或结果不确定的投递。"),
    update: translate(locale, "确认后保存参数修改，投递目标保持不变；后续执行以提供方返回的任务状态为准。") })[action] ?? translate(locale, "请核对目标与操作内容。")
}
export function taskMutationBody({ generation, provider, requestId, target, parameters, id, action }, locale = 'zh-CN') {
  if (!Number.isSafeInteger(generation) || generation < 0 || !string(provider?.owner) || !string(provider?.revision)
    || typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(requestId)) throw new Error(translate(locale, "状态信息不完整，请刷新后重试。"))
  const base = { generation, owner: provider.owner, requestId, expectedRevision: provider.revision }
  if (action) {
    if (!string(id) || !actions.has(action)) throw new Error(translate(locale, "任务操作无效"))
    const task = provider.tasks.find(item => item.id === id)
    if (!task || !availableTaskActions(task).includes(action)) throw new Error(translate(locale, "该任务当前不允许此操作，请刷新核对。"))
    return { ...base, id, action, ...(parameters !== undefined ? { parameters: structuredClone(parameters) } : {}) }
  }
  if (!validDiagnosticConversation(target) || !object(parameters)) throw new Error(translate(locale, "请提供完整投递目标与参数。"))
  return { ...base, target: structuredClone(target), parameters: structuredClone(parameters) }
}

const TASK_WRITE_ROUTES = Object.freeze(['/tasks/create', '/tasks/change'])
/** Rules a signed-in identity passes without a named permission. */
const OPEN_RULES = new Set(['authenticated', 'public'])

/** The permission one write route needs: a permission name, '' when any signed-in identity may, null when the protocol would deny it. */
export function taskRoutePermission(rule) {
  if (!rule) return null
  if (OPEN_RULES.has(rule.permission)) return ''
  return typeof rule.permission === 'string' && rule.permission.includes('.') ? rule.permission : null
}

const taskRoutePermissions = TASK_WRITE_ROUTES.map(path => taskRoutePermission(resolveConsoleHttpPermission('POST', path)))

/**
 * What the Host requires to create or change an administrator task: the permissions of
 * POST /tasks/create and /tasks/change in the protocol's `CONSOLE_HTTP_PERMISSIONS` (`feature.configure`
 * in 1.10), so the page enables writing exactly when the Host would accept it (#64
 * `task-center-permission-mismatch`). A route the protocol does not map (or maps to RPC / bootstrap)
 * is denied by the Host, so writing then stays disabled for everyone (`TASK_WRITE_UNMAPPED`).
 */
export const TASK_WRITE_PERMISSIONS = Object.freeze([...new Set(taskRoutePermissions.filter(Boolean))])
export const TASK_WRITE_UNMAPPED = taskRoutePermissions.some(permission => permission === null)

/**
 * Whether the current identity may write tasks (`has` checks one permission), and which permissions it
 * lacks; `unmapped` routes are never writable.
 */
export function taskWriteAccess(has, unmapped = TASK_WRITE_UNMAPPED) {
  const missing = TASK_WRITE_PERMISSIONS.filter(permission => !has(permission))
  return { allowed: !unmapped && missing.length === 0, missing }
}
