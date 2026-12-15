/**
 * Platform-agnostic image URL thumbnail/original rewriter, mixed-content detector,
 * and bounded LRU cache for Host-proxied media data URLs.
 *
 * Rules splice query/path parameters directly instead of round-tripping through
 * `URLSearchParams` so signed tokens (QQNT `rkey`/`fileid`, Discord `ex`/`is`/`hm`)
 * keep their exact original encoding.
 */

const QQNT_HOSTS = new Set(['multimedia.nt.qq.com.cn', 'gchat.qpic.cn'])
const LEGACY_QPIC_HOSTS = new Set(['gchat.qpic.cn', 'c2cpicdw.qpic.cn'])
const DISCORD_CDN_HOSTS = new Set(['cdn.discordapp.com', 'media.discordapp.net'])
const DISCORD_NON_IMAGE_EXT_RE = /\.(?:mp4|webm|mov|m4v|mkv|ogv|avi|mp3|wav|ogg|opus|m4a|aac|flac|pdf|zip|rar|7z|tar|gz|txt|json|csv|xml|html?)$/i

/** Default thumbnail width / spec for inline chat previews. */
export const MEDIA_THUMB_WIDTH = 720
/** Default thumbnail size for QQNT (`spec=720`) and legacy QPic (`/720`). */
export const QQ_IMAGE_THUMB_SPEC = MEDIA_THUMB_WIDTH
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

function splitUrlHash(rawUrl) {
  const hashIndex = rawUrl.indexOf('#')
  return hashIndex >= 0
    ? { base: rawUrl.slice(0, hashIndex), hash: rawUrl.slice(hashIndex) }
    : { base: rawUrl, hash: '' }
}

/**
 * Rewrite `key=<value>` in a raw URL string without touching other query parameters
 * (preserves exact percent/base64 encoding of signed tokens).
 */
function replaceQueryParam(rawUrl, key, value) {
  const { base, hash } = splitUrlHash(rawUrl)
  const pattern = new RegExp(`([?&])${key}=[^&]*`, 'i')
  if (pattern.test(base)) {
    return `${base.replace(pattern, `$1${key}=${value}`)}${hash}`
  }
  const sep = base.includes('?') ? '&' : '?'
  return `${base}${sep}${key}=${value}${hash}`
}

/**
 * Remove `key=...` from a raw URL string without re-encoding remaining query params.
 */
function removeQueryParam(rawUrl, key) {
  const { base, hash } = splitUrlHash(rawUrl)
  const queryIndex = base.indexOf('?')
  if (queryIndex < 0) return rawUrl
  const pathPart = base.slice(0, queryIndex)
  const queryPart = base.slice(queryIndex + 1)
  const lowerKey = `${key.toLowerCase()}=`
  const kept = queryPart
    .split('&')
    .filter((pair) => pair && !pair.toLowerCase().startsWith(lowerKey))
  return kept.length > 0 ? `${pathPart}?${kept.join('&')}${hash}` : `${pathPart}${hash}`
}

/**
 * Rewrite the trailing size segment (`/0`, `/720`, `/198`, etc.) on legacy QPic paths
 * (`gchatpic_new/...` and `offpic_new/...`) while keeping query and hash intact.
 */
function replaceLegacyQpicSize(rawUrl, targetSpec) {
  const { base: beforeHash, hash } = splitUrlHash(rawUrl)
  const queryIndex = beforeHash.indexOf('?')
  const pathPart = queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash
  const query = queryIndex >= 0 ? beforeHash.slice(queryIndex) : ''

  let nextPath
  if (/\/\d+\/?$/.test(pathPart)) {
    nextPath = pathPart.replace(/\/\d+\/?$/, `/${targetSpec}`)
  } else {
    nextPath = `${pathPart.replace(/\/+$/, '')}/${targetSpec}`
  }
  return `${nextPath}${query}${hash}`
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

function isDiscordCdnImage(parsed) {
  const host = parsed.hostname.toLowerCase()
  if (!DISCORD_CDN_HOSTS.has(host)) return false
  const path = parsed.pathname.toLowerCase()
  if (!path || path === '/') return false
  if (DISCORD_NON_IMAGE_EXT_RE.test(path)) return false
  return true
}

/** Extensible ordered list of platform URL thumbnail/original rewrite rules. */
export const MEDIA_URL_RULES = [
  {
    id: 'qqnt-download',
    match: isQqntDownload,
    rewrite: (rawUrl, mode) =>
      replaceQueryParam(rawUrl, 'spec', String(mode === 'original' ? QQ_IMAGE_ORIGINAL_SPEC : QQ_IMAGE_THUMB_SPEC)),
  },
  {
    id: 'qq-legacy-qpic',
    match: isLegacyQpicPath,
    rewrite: (rawUrl, mode) =>
      replaceLegacyQpicSize(rawUrl, mode === 'original' ? QQ_IMAGE_ORIGINAL_SPEC : QQ_IMAGE_THUMB_SPEC),
  },
  {
    id: 'discord-cdn',
    match: isDiscordCdnImage,
    rewrite: (rawUrl, mode) =>
      mode === 'original'
        ? removeQueryParam(rawUrl, 'width')
        : replaceQueryParam(rawUrl, 'width', String(MEDIA_THUMB_WIDTH)),
  },
]

/** True when `raw` matches any registered thumbnail rewrite rule (QQNT, QPic, Discord CDN, ...). */
export function isRewritableMediaUrl(raw) {
  const info = parseHttpUrl(raw)
  if (!info) return false
  return MEDIA_URL_RULES.some((rule) => rule.match(info.parsed))
}

/** True when `raw` is a recognized QQNT download or legacy QPic image URL. */
export function isQqImageUrl(raw) {
  const info = parseHttpUrl(raw)
  if (!info) return false
  return isQqntDownload(info.parsed) || isLegacyQpicPath(info.parsed)
}

/**
 * Rewrite a supported image URL between thumbnail (`'thumb'`) and original (`'original'`).
 * Unsupported URLs and invalid inputs are returned unchanged.
 */
export function rewriteMediaThumbnailUrl(raw, mode = 'thumb') {
  if (typeof raw !== 'string') return ''
  const info = parseHttpUrl(raw)
  if (!info) return raw
  for (const rule of MEDIA_URL_RULES) {
    if (rule.match(info.parsed)) {
      return rule.rewrite(info.trimmed, mode)
    }
  }
  return info.trimmed
}

/** Thumbnail URL for inline chat bubble preview (720px spec/width for supported CDNs, unchanged otherwise). */
export function getMediaThumbnailUrl(raw) {
  return rewriteMediaThumbnailUrl(raw, 'thumb')
}

/** Full-resolution URL for lightbox viewing and fallback retries. */
export function getMediaOriginalUrl(raw) {
  return rewriteMediaThumbnailUrl(raw, 'original')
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
