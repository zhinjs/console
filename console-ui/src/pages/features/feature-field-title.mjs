import { localizeSchemaField } from '../../i18n/locale.mjs'
import { formatSchemaFieldPresentation } from '../../components/PluginConfigForm/schema-model.mjs'
import { jsonSchemaToField } from './feature-model.mjs'

/** Display name of a feature field, the same one the field editor shows. Apart from `feature-model` to keep the form code off the first screen. */
export function featureFieldTitle(field, locale) {
  return formatSchemaFieldPresentation(field.name, localizeSchemaField(jsonSchemaToField(field.schema), locale)).title
}
