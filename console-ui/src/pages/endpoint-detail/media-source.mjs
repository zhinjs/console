/** Canonical MediaRef must retain its kind and MIME before the SDK's URL safety check. */
export function pickMessageMediaRaw(data, pickLegacy) {
  const media = data?.media
  if (media && typeof media === 'object') {
    if (typeof media.value !== 'string' || !media.value.trim()) return undefined
    if (media.kind === 'url') return media.value.trim()
    if (media.kind === 'base64') {
      if (typeof media.mime_type !== 'string' || !media.mime_type.trim()) return undefined
      return `data:${media.mime_type.trim()};base64,${media.value.trim()}`
    }
    // Local paths, byte objects and streams cannot be fetched by a remote browser.
    return undefined
  }
  return pickLegacy(data)
}

/** The source keys the sandbox adapter's history view checks (`historyMedia.ts`). */
const HISTORY_MEDIA_SOURCE_KEYS = ['url', 'file', 'src', 'href', 'base64']
/** Absent: undefined, null or an empty (blank) string. Anything else, a Buffer included, is a source. */
const absent = value => value === undefined || value === null || (typeof value === 'string' && value.trim() === '')

/** The media kind of a segment type (`record` / `voice` are audio), or null for non-media segments. */
export function historyMediaKind(type) {
  if (type === 'record' || type === 'voice') return 'audio'
  return type === 'image' || type === 'video' || type === 'audio' || type === 'file' ? type : null
}

/**
 * zhinjs/zhin#1250: conversation history keeps a media segment whose bytes were never stored (inline
 * base64 / local files, HTML-rendered images) as the same type without any media (`{ type: 'image', data: {} }`).
 * Only a segment with no `media` and none of the source keys is unsaved; one that still carries any
 * source (a link that may have expired, a local path, a Buffer from live chat or a component preview)
 * keeps the regular media views and their own fallbacks.
 */
export function isUnsavedHistoryMedia(type, data) {
  if (!historyMediaKind(type)) return false
  const record = data && typeof data === 'object' ? data : {}
  return absent(record.media) && HISTORY_MEDIA_SOURCE_KEYS.every(key => absent(record[key]))
}

/** Copy for an unsaved history media segment; same wording as the sandbox adapter's history view. */
export function unsavedHistoryMediaLabel(kind, t) {
  if (kind === 'image') return t("[图片（历史中不可显示）]")
  if (kind === 'video') return t("[视频（历史中不可显示）]")
  if (kind === 'audio') return t("[音频（历史中不可显示）]")
  return t("[文件（历史中不可显示）]")
}

/**
 * Normalize a user-entered media URL from the composer media panel.
 * For images, accepts `https://`, `http://`, `data:image/...`, and `base64://...`.
 * For video/audio, accepts `https://`, `http://`, `data:...`, and `base64://...`.
 */
export function normalizeMediaUrlInput(raw, kind = 'image') {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (/^https?:\/\/\S+$/i.test(trimmed)) return trimmed
  if (/^base64:\/\/[A-Za-z0-9+/=_-]+$/i.test(trimmed)) return trimmed
  if (kind === 'image' && /^data:image\/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) return trimmed
  if (kind !== 'image' && /^data:[A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) return trimmed
  return null
}
