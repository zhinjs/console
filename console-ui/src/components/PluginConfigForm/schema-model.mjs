import { translate } from '../../i18n/locale.mjs'
/** Consume the Host's ConsoleSchema projection. This module edits drafts; only the Host validates. */
export function objectFields(schema) { return schema?.type === 'object' && schema.object && !Array.isArray(schema.object) ? schema.object : {} }
const simpleTypes = new Set(['string', 'number', 'integer', 'boolean', 'const', 'null', 'any', 'constraint'])
const unsupportedKeys = ['$ref', 'anyOf', 'oneOf', 'allOf', 'prefixItems', 'patternProperties', 'additionalProperties']
export function unsupportedFormFields(schema, path = '$', locale = 'zh-CN') {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return [translate(locale, "{0}：Host 未提供可编辑的字段定义", [path])]
  const keyword = unsupportedKeys.find(key => schema[key] !== undefined && schema[key] !== false)
  if (keyword) return [translate(locale, "{0}：{1} 需要源码编辑", [path, keyword])]
  if (schema.type === 'object') {
    if (!schema.object || typeof schema.object !== 'object' || Array.isArray(schema.object)) return [translate(locale, "{0}：对象字段尚未由 Host 投影", [path])]
    return Object.entries(schema.object).flatMap(([key, field]) => unsupportedFormFields(field, `${path}.${key}`, locale))
  }
  if (schema.type === 'list') return schema.inner ? unsupportedFormFields(schema.inner, `${path}[]`, locale) : [translate(locale, "{0}：列表缺少元素定义", [path])]
  if (schema.type === 'dict') return schema.inner ? unsupportedFormFields(schema.inner, `${path}.*`, locale) : []
  if (['union', 'tuple', 'intersect'].includes(schema.type)) return Array.isArray(schema.list) ? schema.list.flatMap((field, i) => unsupportedFormFields(field, `${path}[${i}]`, locale)) : []
  return simpleTypes.has(schema.type) ? [] : [translate(locale, "{0}：{1} 需要源码编辑", [path, String(schema.type ?? translate(locale, "未知类型"))])]
}
function copy(value) { return value === undefined ? undefined : structuredClone(value) }
export function declaredDefaults(schema, value) {
  const current = value === undefined && Object.hasOwn(schema, 'default') ? copy(schema.default) : copy(value)
  if (schema.type === 'object' && current && typeof current === 'object' && !Array.isArray(current)) {
    for (const [key, field] of Object.entries(objectFields(schema))) {
      const child = declaredDefaults(field, current[key])
      if (child !== undefined) Object.defineProperty(current, key, { value: child, enumerable: true, configurable: true, writable: true })
    }
  }
  if (schema.type === 'list' && Array.isArray(current) && schema.inner) return current.map(item => declaredDefaults(schema.inner, item))
  if (schema.type === 'tuple' && Array.isArray(current)) return current.map((item, index) => {
    const field = schema.list?.[index] ?? schema.inner
    return field ? declaredDefaults(field, item) : item
  })
  if (schema.type === 'dict' && current && typeof current === 'object' && !Array.isArray(current) && schema.inner) {
    for (const key of Object.keys(current)) Object.defineProperty(current, key, { value: declaredDefaults(schema.inner, current[key]), enumerable: true, configurable: true, writable: true })
  }
  if (schema.type === 'intersect') return (schema.list ?? []).reduce((value, branch) => branch.type === 'constraint' ? value : declaredDefaults(branch, value), current)
  return current
}
/** Explicit add/branch-selection seed, never an implicit conversion of a saved value. */
export function initialSchemaValue(schema) {
  if (Object.hasOwn(schema, 'default')) return copy(schema.default)
  if (schema.type === 'const') return copy(Object.hasOwn(schema, 'value') ? schema.value : schema.default)
  if (schema.type === 'null') return null
  if (schema.type === 'object') {
    const result = {}
    for (const [key, field] of Object.entries(objectFields(schema))) {
      if (field.required || field.type === 'const' || Object.hasOwn(field, 'default')) {
        const child = initialSchemaValue(field)
        if (child !== undefined) Object.defineProperty(result, key, { value: child, enumerable: true, configurable: true, writable: true })
      }
    }
    return result
  }
  if (schema.type === 'dict') return {}
  if (schema.type === 'intersect') {
    const branches = (schema.list ?? []).filter(field => field.type !== 'constraint')
    const values = branches.map(initialSchemaValue)
    if (values.length && values.every(value => value && typeof value === 'object' && !Array.isArray(value))) return Object.assign({}, ...values)
  }
  if (schema.type === 'list') return []
  if (schema.type === 'tuple') return (schema.list ?? []).map(field => initialSchemaValue(field) ?? null)
  return undefined
}
/** Presentation only, never a replacement for Host validation or a claim of branch validity. */
export function matchingSchemaBranches(branches, value) {
  function matches(field, current) {
    if (field.type === 'const') return JSON.stringify(current) === JSON.stringify(Object.hasOwn(field, 'value') ? field.value : field.default)
    if (field.type === 'null') return current === null
    if (field.type === 'object' || field.type === 'dict') {
      if (!current || typeof current !== 'object' || Array.isArray(current)) return false
      return Object.entries(objectFields(field)).every(([key, child]) => child.type !== 'const' || matches(child, current[key]))
    }
    if (field.type === 'list' || field.type === 'tuple') return Array.isArray(current)
    if (field.type === 'number' || field.type === 'integer') return typeof current === 'number'
    if (field.type === 'any') return true
    return typeof current === field.type
  }
  return branches.flatMap((field, index) => matches(field, value) ? [index] : [])
}
/** Own-property writes preserve unknown siblings, literal dots and array structure; never use dotted paths. */
export function updateObjectField(value, key, child) {
  const next = value && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {}
  if (child === undefined) delete next[key]
  else Object.defineProperty(next, key, { value: child, enumerable: true, configurable: true, writable: true })
  return next
}
export function updateListItem(value, index, child) {
  const next = [...value]; next[index] = child; return next
}
/** Empty fields stay absent. Invalid numeric drafts stay strings so Host feedback never loses user input. */
export function numericDraft(text) {
  if (text === '') return undefined
  if (/^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(text)) return text
  const number = Number(text)
  return text.trim() && Number.isFinite(number) ? number : text
}
export function requiredGuidance(schema, value, path = '$') {
  const entries = []
  for (const [key, field] of Object.entries(objectFields(schema))) {
    const child = value?.[key]
    const childPath = `${path}.${key}`
    if (field.required && child === undefined && !Object.hasOwn(field, 'default')) entries.push(childPath)
    if (child && field.type === 'object') entries.push(...requiredGuidance(field, child, childPath))
    if (field.type === 'list' && field.inner && Array.isArray(child)) child.forEach((item, i) => entries.push(...requiredGuidance(field.inner, item, `${childPath}[${i}]`)))
  }
  return entries
}
export function hostValidationSummary(checked, locale = 'zh-CN') {
  if (!checked) return null
  if (!checked.valid) return translate(locale, "配置未通过 Host 校验，请根据字段提示修改。")
  if (checked.missingEnv?.length) return translate(locale, "字段格式已通过校验，但环境变量尚未配置，不能完成最小配置。")
  return translate(locale, "Host 校验通过，可以保存配置。")
}

/**
 * Presentation group of one field: an explicit annotation (`group`, `x-group`, or the Host's
 * `x-zhin-config.group`) when the schema has one. Unannotated fields return null.
 */
export function configFieldGroup(field) {
  const value = field?.group ?? field?.['x-group'] ?? field?.['x-zhin-config']?.group
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** Objects, lists, unions, JSON values and multi-line text need a full row; scalars share one. */
export function isWideConfigField(field) {
  if (!field) return true
  if (field.component === 'textarea') return true
  if (field.type === 'union') return !(field.list?.length && field.list.every(branch => branch.type === 'const'))
  return !['string', 'number', 'integer', 'boolean', 'const', 'null'].includes(field.type)
}

/**
 * Root fields of a form in display groups: annotated groups in first-seen order, each keeping
 * declaration order. Without annotations, one unnamed group. Order inside the draft is unchanged.
 */
export function configFieldLayout(entries) {
  const groups = []
  const byKey = new Map()
  for (const entry of entries) {
    const key = configFieldGroup(entry[1])
    let group = byKey.get(key)
    if (!group) { group = { title: key, fields: [] }; byKey.set(key, group); groups.push(group) }
    group.fields.push(entry)
  }
  // Unannotated fields come first, so a partly annotated schema does not open with a heading-less tail.
  return groups.sort((a, b) => (a.title === null ? -1 : 0) - (b.title === null ? -1 : 0))
}

/** A numeric field whose key ends in `Ms` (`timeoutMs`, `retryDelayMs`) holds milliseconds. */
export function isMillisecondField(name, field) {
  return (field?.type === 'number' || field?.type === 'integer') && typeof name === 'string' && /[a-z0-9]Ms$/u.test(name)
}

/** Title of a field typed in seconds: an authored 「（毫秒）」 / "(ms)" suffix would contradict the input. */
export function secondsFieldTitle(title) { return title.replace(/(\S)\s*[（(]\s*(?:毫秒|ms|milliseconds)\s*[）)]$/iu, '$1') }

/** Milliseconds shown as seconds: `1500` → `'1.5'`; anything else (unset, env reference) passes through as text. */
export function secondsText(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return value === undefined || value === null ? '' : String(value)
  return String(Number((value / 1000).toFixed(3)))
}

/** Typed seconds back to the stored milliseconds; text that is not a number stays a draft for validation. */
export function millisecondsFromSecondsText(text) {
  const draft = numericDraft(text.trim())
  return typeof draft === 'number' ? Math.round(draft * 1000) : draft
}

function stripTrailingPunctuation(text) {
  return text.trim().replace(/[。.;；:：,，]+$/u, '').trim()
}

function cleanParentheticalHint(raw) {
  const parts = raw
    .split(/[，,、;；]/u)
    .map(part => part.trim())
    .filter(Boolean)
    .filter(part => !/^(?:默认(?:\s|[:：]|$)|default\b)/iu.test(part))
  return parts.join('，')
}

/**
 * Derive human-readable Settings presentation from a JSON Schema field.
 * Extracts a concise title from `description` when `title` is absent, deduplicates
 * the helper text, and keeps raw camelCase keys for developer mode / tooltip only.
 * Expects a field localized by `localizeSchemaField`; its English title is used only when neither
 * a title nor the description gives one.
 */
export function formatSchemaFieldPresentation(name, field, developerMode = false, labelOverride) {
  const rawKey = typeof field?.key === 'string' && field.key.trim() ? field.key.trim() : name
  const rawDesc = typeof field?.description === 'string' ? field.description.trim() : ''
  const explicitTitle = typeof labelOverride === 'string' && labelOverride.trim()
    ? labelOverride.trim()
    : typeof field?.title === 'string' && field.title.trim()
      ? field.title.trim()
      : null

  const english = field?.['x-i18n']?.en
  const englishTitle = typeof english?.title === 'string' && english.title.trim() ? english.title.trim() : null
  // An English description standing in for a missing one must not outrank the English title.
  const derivable = rawDesc && !(englishTitle && rawDesc === (typeof english.description === 'string' ? english.description.trim() : ''))

  let title = explicitTitle ?? englishTitle ?? rawKey
  let description = rawDesc || undefined

  if (explicitTitle) {
    if (rawDesc && stripTrailingPunctuation(rawDesc) === stripTrailingPunctuation(explicitTitle)) {
      description = undefined
    }
  } else if (derivable) {
    const firstSentenceMatch = /^([^。；;\n]+?)(?:[。；;\n]+([\s\S]*))?$/u.exec(rawDesc)
    const firstSentence = (firstSentenceMatch?.[1] ?? rawDesc).trim()
    const restSentence = (firstSentenceMatch?.[2] ?? '').trim()
    const parenMatch = /^(.*?)[（(]([^）)]+)[）)]\s*$/u.exec(firstSentence)
    let lead = stripTrailingPunctuation(parenMatch ? parenMatch[1] : firstSentence)
    const paren = parenMatch ? parenMatch[2].trim() : ''

    if (lead.startsWith('是否') && lead.length > 2) {
      lead = lead.slice(2).trim()
    }

    if (lead.length >= 2 && lead.length <= 28) {
      title = lead
      const cleanedParen = paren ? cleanParentheticalHint(paren) : ''
      const combined = [cleanedParen, restSentence].filter(Boolean).join('。')
      description = combined && stripTrailingPunctuation(combined) !== stripTrailingPunctuation(title)
        ? combined
        : undefined
    }
  }

  const keyHint = rawKey && rawKey !== title ? rawKey : undefined
  const codeKey = developerMode ? keyHint : undefined
  return { title, description, codeKey, keyHint }
}
