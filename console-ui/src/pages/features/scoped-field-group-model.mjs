/**
 * Pure field-bucketing helpers for `<ScopedFieldGroup>` (simplified multi-level feature settings).
 *
 * Fields at a scope below 全局 are split into three visual buckets:
 * 1. `primary`  — editable fields shown directly as a clean form (customized fields, or all editable
 *                 fields when none are customized yet and there are at most `maxDirectDefaults`).
 * 2. `more`     — remaining unmodified editable fields tucked inside a collapsible `更多设置 (N)`.
 * 3. `readOnly` — non-editable fields rendered separately as compact read-only key → value rows.
 */
import { featureGlobalHref } from '../../console-routes.mjs'
import { scopeHref } from '../../scope/scope-tree.mjs'

export const DEFAULT_DIRECT_EDITABLE_LIMIT = 3

/**
 * Partition feature fields into `{ primary, more, readOnly }`.
 *
 * - Read-only fields (`!field.editable`) always go to `readOnly`.
 * - If no editable field is customized yet and there are ≤ `maxDirectDefaults` editable fields,
 *   show all editable fields directly in `primary` so users do not have to expand 「更多设置」 for 1–3 fields.
 * - Otherwise, show customized editable fields in `primary` and tuck unmodified editable fields into `more`.
 */
export function bucketScopedFields(fields = [], options = {}) {
  const maxDirectDefaults = typeof options.maxDirectDefaults === 'number' && options.maxDirectDefaults >= 0
    ? options.maxDirectDefaults
    : DEFAULT_DIRECT_EDITABLE_LIMIT
  const editable = []
  const readOnly = []
  for (const field of fields) {
    if (field?.editable) editable.push(field)
    else if (field) readOnly.push(field)
  }
  const customized = editable.filter(field => field.overridden)
  const unmodified = editable.filter(field => !field.overridden)
  if (customized.length === 0 && editable.length <= maxDirectDefaults) {
    return { primary: editable, more: [], readOnly }
  }
  return { primary: customized, more: unmodified, readOnly }
}

/** Structural value equality for dirty-checking inline field drafts against their current effective value. */
export function sameFieldValue(a, b) {
  if (Object.is(a, b)) return true
  if (a === undefined || b === undefined) return false
  try { return JSON.stringify(a) === JSON.stringify(b) }
  catch { return false }
}

/**
 * Where a user can modify read-only fields shown at `level`:
 * - On `conversation`, link to the nearest editable parent scope (`endpoint` or `adapter`) if declared, else global.
 * - On `adapter` / `endpoint`, non-editable fields are global-only, so link to the plugin's global config page.
 */
export function readOnlyEditTarget(level, scope, plugin, levels = []) {
  const declared = Array.isArray(levels) ? levels : []
  if (level === 'conversation') {
    if (declared.includes('endpoint') && scope?.adapter && scope?.endpoint) {
      return { kind: 'parent', href: scopeHref({ adapter: scope.adapter, endpoint: scope.endpoint }, 'features') }
    }
    if (declared.includes('adapter') && scope?.adapter) {
      return { kind: 'parent', href: scopeHref({ adapter: scope.adapter }, 'features') }
    }
  }
  return { kind: 'global', href: featureGlobalHref(plugin) }
}
