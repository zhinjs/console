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

const HISTORY_MEDIA_SOURCE_KEYS = ['url', 'file', 'src', 'href', 'base64', 'path']
const nonEmpty = value => typeof value === 'string' && value.trim().length > 0

/** The media kind of a segment type (`record` / `voice` are audio), or null for non-media segments. */
export function historyMediaKind(type) {
  if (type === 'record' || type === 'voice') return 'audio'
  return type === 'image' || type === 'video' || type === 'audio' || type === 'file' ? type : null
}

/**
 * zhinjs/zhin#1250: conversation history keeps a media segment whose bytes were never stored (inline
 * base64 / local files, HTML-rendered images) as the same type without any media (`{ type: 'image', data: {} }`).
 * Such a segment was not saved in history; one that still names a source (a link that may have expired,
 * a local path) is not.
 */
export function isUnsavedHistoryMedia(type, data) {
  if (!historyMediaKind(type)) return false
  const record = data && typeof data === 'object' ? data : {}
  const media = record.media && typeof record.media === 'object' ? record.media : undefined
  return !nonEmpty(media?.value) && !HISTORY_MEDIA_SOURCE_KEYS.some(key => nonEmpty(record[key]))
}

/** Copy for an unsaved history media segment; same wording as the sandbox adapter's history view. */
export function unsavedHistoryMediaLabel(kind, t) {
  if (kind === 'image') return t("[图片（历史中不可显示）]")
  if (kind === 'video') return t("[视频（历史中不可显示）]")
  if (kind === 'audio') return t("[音频（历史中不可显示）]")
  return t("[文件（历史中不可显示）]")
}
