/**
 * Pure helpers for omitting root object fields (such as adapter `endpoints`) from
 * `PluginConfigForm` while preserving their existing YAML/JSON values untouched on save
 * and preventing excluded fields from blocking validation.
 */
import { configurationRuntimeStatus } from './config-live-status.mjs'

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Deduplicates `excludedFieldNames` and `excludeFields` into a stable list.
 * When `isAdapter` is true and `excludeAdapterEndpoints` is true, `'endpoints'` is included.
 */
export function resolveExcludedFields(excludedFieldNames, excludeFields, { isAdapter = false, excludeAdapterEndpoints = false } = {}) {
  const seen = new Set()
  const result = []
  const add = list => {
    if (!Array.isArray(list)) return
    for (const item of list) {
      if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
        seen.add(item)
        result.push(item)
      }
    }
  }
  add(excludedFieldNames)
  add(excludeFields)
  if (isAdapter && excludeAdapterEndpoints && !seen.has('endpoints')) {
    seen.add('endpoints')
    result.push('endpoints')
  }
  return result
}

/**
 * Copies any excluded root fields from `current` (the loaded baseline) onto `next` (the
 * submitted draft) untouched, and drops any draft-invented excluded keys that were absent
 * in `current`. Non-object values pass through unchanged.
 */
export function preserveExcludedFields(next, current, excludedFields) {
  if (!Array.isArray(excludedFields) || excludedFields.length === 0 || !isRecord(next)) return next
  const excluded = new Set(excludedFields)
  const result = {}
  for (const [key, value] of Object.entries(next)) {
    if (!excluded.has(key)) result[key] = value
    else if (isRecord(current) && Object.hasOwn(current, key)) result[key] = structuredClone(current[key])
  }
  if (isRecord(current)) {
    for (const key of excluded) {
      if (Object.hasOwn(current, key) && !Object.hasOwn(result, key)) {
        result[key] = structuredClone(current[key])
      }
    }
  }
  return result
}

/** Extracts the top-level field name from a Host validation path (`$.endpoints[0]`, `/endpoints/0`, `endpoints.0`). */
export function validationPathRootField(path) {
  if (typeof path !== 'string') return null
  let rest = path.trim()
  if (!rest) return null
  if (rest.startsWith('$.')) rest = rest.slice(2)
  else if (rest.startsWith('$[')) {
    const quoted = rest.match(/^\$\[(?:"([^"]+)"|'([^']+)')\]/u)
    if (quoted) return quoted[1] ?? quoted[2] ?? null
    rest = rest.slice(1)
  } else if (rest.startsWith('/')) rest = rest.slice(1)
  const match = rest.match(/^([^./[\]]+)/u)
  return match ? match[1] : null
}

/**
 * Filters out validation errors belonging to excluded root fields so saving global
 * settings never fails because of an excluded field (such as legacy YAML `endpoints`).
 */
export function filterExcludedValidation(validation, excludedFields) {
  if (!validation || !Array.isArray(excludedFields) || excludedFields.length === 0) return validation
  if (!Array.isArray(validation.errors) || validation.errors.length === 0) return validation
  const excluded = new Set(excludedFields)
  const remaining = validation.errors.filter(item => {
    const root = validationPathRootField(item?.path)
    return !root || !excluded.has(root)
  })
  if (remaining.length === validation.errors.length) return validation
  return {
    ...validation,
    errors: remaining,
    valid: remaining.length === 0 && validation.schemaAvailable !== false,
  }
}

/**
 * Whether `autoApply` should dispatch `config:apply` after `config:replace-source`:
 * true when the Host supports explicit apply and the save response did not already
 * settle the new revision as applied or restart-pending.
 */
export function shouldAutoApplyConfig(saveResult, supportsApply) {
  if (!supportsApply || !saveResult?.revision) return false
  const state = configurationRuntimeStatus(saveResult, saveResult.revision)
  if (state.kind === 'applied') return false
  if ((state.kind === 'pending' || state.kind === 'partial') && state.application?.sourceRevision === saveResult.revision) {
    return false
  }
  return true
}
