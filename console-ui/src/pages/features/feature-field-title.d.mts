import type { Locale } from '../../i18n/locale.mjs'
import type { FeatureFieldRow } from './feature-model.mjs'
export function featureFieldTitle(field: Pick<FeatureFieldRow, 'name' | 'schema'>, locale: Locale): string
