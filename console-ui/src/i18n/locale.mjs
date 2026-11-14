import { englishMessages } from './messages.en.mjs'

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

/** Only explicitly authored UI copy is translated. Interpolated values are inserted verbatim. */
export function translate(locale, message, values = [], context) {
  if (typeof message !== 'string') return message
  const contextualKey = context ? `${context}\u0004${message}` : message
  const key = Object.hasOwn(englishMessages, contextualKey) ? contextualKey : message
  const template = locale === 'en' && Object.hasOwn(englishMessages, key) ? englishMessages[key] : message
  return template.replace(/\{(\d+)\}/gu, (placeholder, index) => Number(index) < values.length ? String(values[Number(index)]) : placeholder)
}

/**
 * Presentation only. Field names, validation, defaults and option values retain their identity.
 * Each text falls back independently: the current locale's `x-i18n` entry → the schema's own
 * `title` / `description` → the `en` entry. The caller falls back to the field key for a title.
 * A schema without `x-i18n` is returned unchanged.
 */
export function localizeSchemaField(field, locale) {
  if (!field || typeof field !== 'object') return field
  const catalog = record(field['x-i18n']) ? field['x-i18n'] : undefined
  const options = field.options ?? (Array.isArray(field.enum) ? field.enum.map(value => ({ value, label: String(value) })) : undefined)
  const localizedOptions = Array.isArray(options) && options.some(option => record(option?.['x-i18n'])) || catalog
  if (!catalog && !localizedOptions) return field
  const copy = record(catalog?.[locale]) ? catalog[locale] : {}
  const english = record(catalog?.en) ? catalog.en : {}
  const pick = name => typeof copy[name] === 'string' ? copy[name] : typeof field[name] === 'string' ? field[name] : typeof english[name] === 'string' ? english[name] : undefined
  const title = pick('title'), description = pick('description')
  let optionsChanged = false
  const translatedOptions = Array.isArray(options) && localizedOptions ? options.map(option => {
    const own = record(option?.['x-i18n']) ? option['x-i18n'] : {}
    const label = [copy.enumLabels?.[String(option.value)], own[locale]?.title].find(text => typeof text === 'string')
      ?? (locale === DEFAULT_LOCALE ? undefined : [english.enumLabels?.[String(option.value)], own.en?.title].find(text => typeof text === 'string'))
    if (typeof label !== 'string' || label === option.label) return option
    optionsChanged = true
    return { ...option, label }
  }) : undefined
  // Nothing to translate for this locale: keep the caller's object (stable identity for memoized editors).
  if (title === field.title && description === field.description && !optionsChanged && (translatedOptions === undefined || field.options)) return field
  return {
    ...field,
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
    ...(translatedOptions ? { options: translatedOptions } : {}),
  }
}

/**
 * A Plugin's display name for the interface locale: `displayNameI18n[locale]` → `displayNameI18n.en`
 * → the untranslated `displayName` → `fallback` (normally the instance key).
 */
export function localizedDisplayName(item, locale, fallback = '') {
  const catalog = record(item?.displayNameI18n) ? item.displayNameI18n : record(item?.metadata?.displayNameI18n) ? item.metadata.displayNameI18n : {}
  for (const text of [catalog[locale], catalog.en, item?.displayName]) if (typeof text === 'string' && text.trim()) return text
  return fallback
}

function record(value) { return !!value && typeof value === 'object' && !Array.isArray(value) }
