/**
 * The English catalog (~446KB) is loaded only when English is used (#64 `english-catalog-lazy`): the
 * default Chinese interface never downloads it. Until it is installed, `translate` keeps the source text.
 */
let englishMessages = null
let englishLoading = null

/** Whether English copy is available now. */
export function englishCatalogReady() { return englishMessages !== null }

/** Installs a catalog directly (tests and pre-bundled hosts); `loadEnglishCatalog` does this on demand. */
export function installEnglishCatalog(messages) {
  if (!messages || typeof messages !== 'object') throw new TypeError('English catalog must be an object')
  englishMessages = messages
}

/** Loads the English catalog once; resolves when `translate('en', …)` returns English. */
export function loadEnglishCatalog() {
  if (englishMessages) return Promise.resolve()
  englishLoading ??= import('./messages.en.mjs').then(
    (module) => { installEnglishCatalog(module.englishMessages) },
    (error) => { englishLoading = null; throw error },
  )
  return englishLoading
}

export const LOCALE_STORAGE_KEY = 'zhin.console.locale'
export const DEFAULT_LOCALE = 'zh-CN'

export function isLocale(value) { return value === 'zh-CN' || value === 'en' }

/** Explicit saved preference only. Browser language never changes the Chinese default. */
export function readLocale(storage) {
  try { const value = storage?.getItem(LOCALE_STORAGE_KEY); return isLocale(value) ? value : DEFAULT_LOCALE }
  catch { return DEFAULT_LOCALE }
}

/** Storage failure does not discard the current session's chosen interface language. */
export function saveLocale(storage, locale) {
  if (!isLocale(locale)) throw new TypeError('Unsupported Console locale')
  try { storage?.setItem(LOCALE_STORAGE_KEY, locale); return true } catch { return false }
}

const englishPlurals = new Intl.PluralRules('en')

/**
 * A count-bearing English entry is `{ one, other }`: the form follows the count in `{0}` (a number,
 * or a string of digits). Anything that is not a plain count (formatted 「1,234」, text) takes `other`.
 */
function pluralForm(forms, count) {
  const value = typeof count === 'number' ? count : typeof count === 'string' && /^-?\d+(?:\.\d+)?$/u.test(count.trim()) ? Number(count) : NaN
  const category = Number.isFinite(value) ? englishPlurals.select(value) : 'other'
  return typeof forms?.[category] === 'string' ? forms[category] : forms.other
}

/** Only explicitly authored UI copy is translated. Interpolated values are inserted verbatim. */
export function translate(locale, message, values = [], context) {
  if (typeof message !== 'string') return message
  const catalog = locale === 'en' ? englishMessages : null
  const contextualKey = context ? `${context}\u0004${message}` : message
  const key = catalog && Object.hasOwn(catalog, contextualKey) ? contextualKey : message
  const entry = catalog && Object.hasOwn(catalog, key) ? catalog[key] : message
  const template = typeof entry === 'string' ? entry : pluralForm(entry, values[0])
  return template.replace(/\{(\d+)\}/gu, (placeholder, index) => Number(index) < values.length ? String(values[Number(index)]) : placeholder)
}

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const firstText = (...values) => values.find(value => typeof value === 'string' && value.trim())

/** Title of a localized field where no description-derived title applies: its own, then the English one. */
export function schemaFieldTitle(field) { return firstText(field?.title, field?.['x-i18n']?.en?.title) }

/**
 * Presentation only. Field names, validation, defaults and option values retain their identity.
 * Each text falls back on its own: the interface language, the schema's own text, then English.
 * A missing title stays missing here: the form first derives one from the description
 * (`formatSchemaFieldPresentation`), which also applies the English title and the key.
 */
export function localizeSchemaField(field, locale) {
  if (!field) return field
  const copy = isRecord(field['x-i18n']?.[locale]) ? field['x-i18n'][locale] : {}
  const english = isRecord(field['x-i18n']?.en) ? field['x-i18n'].en : {}
  const title = firstText(copy.title) ?? field.title
  const description = firstText(copy.description, field.description, english.description) ?? field.description
  const source = field.options ?? (Array.isArray(field.enum) ? field.enum.map(value => ({ value, label: String(value) })) : undefined)
  let relabelled = false
  const options = Array.isArray(source) ? source.map(option => {
    const value = String(option.value)
    // A label equal to the value was generated, not authored, so English still reads better.
    const label = firstText(copy.enumLabels?.[value], option['x-i18n']?.[locale]?.title,
      ...(option.label === value ? [english.enumLabels?.[value], option['x-i18n']?.en?.title] : [])) ?? option.label
    if (label === option.label) return option
    relabelled = true
    return { ...option, label }
  }) : undefined
  if (title === field.title && description === field.description && !relabelled) return field
  return {
    ...field,
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
    ...(relabelled ? { options } : {}),
  }
}
