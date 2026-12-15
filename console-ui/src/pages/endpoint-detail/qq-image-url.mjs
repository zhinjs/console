/**
 * Pure helpers for QQ image URL rewriting (thumbnail ↔ original), mixed-content detection,
 * and bounded LRU caching for Host-proxied media data URLs.
 *
 * Inspired by Icalingua-plus-plus's `qqImageUrl.ts`: preserves raw `rkey` / `fileid` query
 * encoding by splicing `spec=` directly instead of round-tripping through `URLSearchParams`.
 */

const QQNT_HOSTS = new Set(['multimedia.nt.qq.com.cn', 'gchat.qpic.cn'])
const LEGACY_QPIC_HOSTS = new Set(['gchat.qpic.cn', 'c2cpicdw.qpic.cn'])

/** Default thumbnail size for QQNT (`spec=720`) and legacy QPic (`/720`). */
export const QQ_IMAGE_THUMB_SPEC = 720
/** Original full-resolution spec (`spec=0` / `/0`). */
export const QQ_IMAGE_ORIGINAL_SPEC = 0

function parseHttpUrl(raw) {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!/^https?:\/\//i.test(trimmed)) return null
  try {
    return { trimmed, parsed: new URL(trimmed) }
  } catch {
    return null
  }
}

function isQqntDownload(parsed) {
  const host = parsed.hostname.toLowerCase()
  const path = parsed.pathname.toLowerCase()
  return QQNT_HOSTS.has(host) && path === '/download'
}

function isLegacyQpicPath(parsed) {
  const host = parsed.hostname.toLowerCase()
  const path = parsed.pathname.toLowerCase()
  if (!LEGACY_QPIC_HOSTS.has(host)) return false
  return path.startsWith('/gchatpic_new/') || path.startsWith('/offpic_new/')
}

/** True when `raw` is a recognized QQNT download or legacy QPic image URL. */
export function isQqImageUrl(raw) {
  const info = parseHttpUrl(raw)
  if (!info) return false
  return isQqntDownload(info.parsed) || isLegacyQpicPath(info.parsed)
}

/**
 * Rewrite `spec=<n>` in a raw URL string without touching other query parameters
 * (preserves exact percent/base64 encoding of `rkey` and `fileid`).
 */
function replaceQuerySpec(rawUrl, targetSpec) {
  const hashIndex = rawUrl.indexOf('#')
  const base = hashIndex >= 0 ? rawUrl.slice(0, hashIndex) : rawUrl
  const hash = hashIndex >= 0 ? rawUrl.slice(hashIndex) : ''

  const specPattern = /([?&])spec=[^&]*/i
  if (specPattern.test(base)) {
    return `${base.replace(specPattern, `$1spec=${targetSpec}`)}${hash}`
  }
  const sep = base.includes('?') ? '&' : '?'
  return `${base}${sep}spec=${targetSpec}${hash}`
}

/**
 * Rewrite the trailing size segment (`/0`, `/720`, `/198`, etc.) on legacy QPic paths
 * (`gchatpic_new/...` and `offpic_new/...`) while keeping query and hash intact.
 */
function replaceLegacyQpicSize(rawUrl, targetSpec) {
  const hashIndex = rawUrl.indexOf('#')
  const beforeHash = hashIndex >= 0 ? rawUrl.slice(0, hashIndex) : rawUrl
  const hash = hashIndex >= 0 ? rawUrl.slice(hashIndex) : ''

  const queryIndex = beforeHash.indexOf('?')
  const pathPart = queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash
  const query = queryIndex >= 0 ? beforeHash.slice(queryIndex) : ''

  // Legacy QPic format:
  //   /gchatpic_new/<uin>/<group>-<id>-<md5>/<size>
  //   /offpic_new/<uin>/<id>/<size>
  // Replace trailing /<digits> if present; otherwise append /<targetSpec>.
  let nextPath
  if (/\/\d+\/?$/.test(pathPart)) {
    nextPath = pathPart.replace(/\/\d+\/?$/, `/${targetSpec}`)
  } else {
    nextPath = `${pathPart.replace(/\/+$/, '')}/${targetSpec}`
  }
  return `${nextPath}${query}${hash}`
}

/**
 * Rewrite a QQ image URL between thumbnail (`'thumb'` → 720) and original (`'original'` → 0).
 * Non-QQ URLs and invalid inputs are returned unchanged.
 */
export function rewriteQqImageUrl(raw, mode = 'thumb') {
  if (typeof raw !== 'string') return ''
  const info = parseHttpUrl(raw)
  if (!info) return raw
  const targetSpec = mode === 'original' ? QQ_IMAGE_ORIGINAL_SPEC : QQ_IMAGE_THUMB_SPEC
  if (isQqntDownload(info.parsed)) {
    return replaceQuerySpec(info.trimmed, targetSpec)
  }
  if (isLegacyQpicPath(info.parsed)) {
    return replaceLegacyQpicSize(info.trimmed, targetSpec)
  }
  return info.trimmed
}

/** Thumbnail URL for inline chat bubble preview (720px spec for QQ images, unchanged otherwise). */
export function getQqImageThumbnailUrl(raw) {
  return rewriteQqImageUrl(raw, 'thumb')
}

/** Full-resolution URL for lightbox viewing and fallback retries (0 spec for QQ images, unchanged otherwise). */
export function getQqImageOriginalUrl(raw) {
  return rewriteQqImageUrl(raw, 'original')
}

/**
 * True when an `http://` image URL would be blocked or upgraded as mixed content on an `https:` page.
 */
export function isMixedContentUrl(raw, pageProtocol) {
  if (typeof raw !== 'string') return false
  const proto =
    typeof pageProtocol === 'string'
      ? pageProtocol
      : typeof globalThis !== 'undefined' && typeof globalThis.location?.protocol === 'string'
        ? globalThis.location.protocol
        : ''
  return proto.toLowerCase() === 'https:' && /^http:\/\//i.test(raw.trim())
}

/**
 * Bounded in-memory LRU cache for resolved media proxy data URLs (default 100 entries).
 */
export function createMediaProxyCache(maxEntries = 100) {
  const limit = Number.isInteger(maxEntries) && maxEntries > 0 ? maxEntries : 100
  const store = new Map()

  return {
    get(key) {
      if (!store.has(key)) return undefined
      const value = store.get(key)
      // Refresh recency for LRU eviction.
      store.delete(key)
      store.set(key, value)
      return value
    },
    set(key, value) {
      if (store.has(key)) {
        store.delete(key)
      } else if (store.size >= limit) {
        const oldestKey = store.keys().next().value
        if (oldestKey !== undefined) store.delete(oldestKey)
      }
      store.set(key, value)
    },
    has(key) {
      return store.has(key)
    },
    delete(key) {
      return store.delete(key)
    },
    clear() {
      store.clear()
    },
    get size() {
      return store.size
    },
  }
}
