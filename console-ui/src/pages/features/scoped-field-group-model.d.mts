import type { Scope } from '../../scope/scope-tree.mjs'
import type { FeatureFieldRow, FeatureLevel, FeatureOverrideLevel } from './feature-model.mjs'

export const DEFAULT_DIRECT_EDITABLE_LIMIT: 3

export interface ScopedFieldBuckets {
  readonly primary: FeatureFieldRow[]
  readonly more: FeatureFieldRow[]
  readonly readOnly: FeatureFieldRow[]
}

export function bucketScopedFields(
  fields?: readonly FeatureFieldRow[],
  options?: { readonly maxDirectDefaults?: number },
): ScopedFieldBuckets

export function sameFieldValue(a: unknown, b: unknown): boolean

export interface ReadOnlyEditTarget {
  readonly kind: 'parent' | 'global'
  readonly href: string
}

export function readOnlyEditTarget(
  level: FeatureOverrideLevel,
  scope: Scope | undefined,
  plugin: string,
  levels?: readonly FeatureLevel[],
): ReadOnlyEditTarget
