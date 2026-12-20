import { translate } from '../../i18n/locale.mjs'
import { getMediaThumbnailUrl } from './media-thumbnail-url.mjs'
import { isUnsavedHistoryMedia } from './media-source.mjs'

/** 25 MiB local file attachment guard. */
export const MAX_LOCAL_ATTACHMENT_BYTES = 25 * 1024 * 1024

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|svg|avif|ico)$/i
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|mkv|ogv|avi)$/i
const AUDIO_EXT_RE = /\.(mp3|wav|ogg|opus|m4a|aac|flac|amr|silk|weba)$/i

/** Classify a local File into image / video / audio / file by MIME type, with filename fallback. */
export function classifyFileAttachmentType(file) {
  const mime = typeof file?.type === 'string' ? file.type.trim().toLowerCase() : ''
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  const name = typeof file?.name === 'string' ? file.name.trim() : ''
  if (IMAGE_EXT_RE.test(name)) return 'image'
  if (VIDEO_EXT_RE.test(name)) return 'video'
  if (AUDIO_EXT_RE.test(name)) return 'audio'
  return 'file'
}

export function isAttachmentTooLarge(file, maxBytes = MAX_LOCAL_ATTACHMENT_BYTES) {
  return typeof file?.size === 'number' && Number.isFinite(file.size) && file.size > maxBytes
}

export function formatFileSize(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`
}

export function formatRecordingDuration(seconds) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  const mins = Math.floor(safe / 60)
  const rest = safe % 60
  return `${String(mins).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
}

/**
 * Detect an active `@query` mention trigger immediately before `cursorPos`.
 * Returns `{ start, end, query }` or `null`.
 */
export function findActiveMentionQuery(text, cursorPos) {
  if (typeof text !== 'string') return null
  const end = typeof cursorPos === 'number' && cursorPos >= 0 ? Math.min(cursorPos, text.length) : text.length
  const prefix = text.slice(0, end)
  const atIndex = prefix.lastIndexOf('@')
  if (atIndex < 0) return null
  // Do not trigger inside email addresses or legacy `[@name]` tokens.
  if (atIndex > 0) {
    const before = prefix[atIndex - 1]
    if (/[A-Za-z0-9._+\-[]/.test(before)) return null
  }
  const query = prefix.slice(atIndex + 1)
  if (/[\s\r\n]/.test(query)) return null
  return { start: atIndex, end, query }
}

/**
 * Filter group members (plus optional `@全体成员`) for the mention autocomplete popover.
 */
export function filterMentionCandidates(members, query, options = {}) {
  const { includeAll = true, allLabel = '全体成员', limit = 20 } = options
  const q = typeof query === 'string' ? query.trim().toLowerCase() : ''
  const result = []

  if (includeAll) {
    const allMatch =
      !q ||
      'all'.includes(q) ||
      'everyone'.includes(q) ||
      '全体成员'.includes(q) ||
      allLabel.toLowerCase().includes(q)
    if (allMatch) {
      result.push({ uid: 'all', name: allLabel, role: 'all', isAll: true })
    }
  }

  const seen = new Set(['all'])
  for (const m of members ?? []) {
    if (!m || typeof m !== 'object') continue
    const uid = String(m.uid ?? m.user_id ?? m.id ?? '').trim()
    if (!uid || seen.has(uid)) continue
    const name = String(m.name ?? m.nickname ?? m.card ?? uid).trim() || uid
    const haystack = `${uid} ${name}`.toLowerCase()
    if (!q || haystack.includes(q)) {
      seen.add(uid)
      result.push({ uid, name, role: String(m.role ?? 'member'), isAll: false })
      if (result.length >= limit) break
    }
  }

  return result
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Convert plain composer text + recorded `{ target, name }` mention mappings into canonical segments.
 * Recorded mentions become `{ type: 'mention', data: { target, name } }`; remaining text chunks
 * are parsed with `parseBase` (preserving `[face:id]`, `[@...]`, etc.).
 */
export function buildTextAndMentionSegments(text, pendingMentions, parseBase) {
  if (typeof text !== 'string' || !text) return []
  const validMentions = []
  const seenNames = new Set()
  for (const item of pendingMentions ?? []) {
    if (!item || typeof item !== 'object') continue
    const target = String(item.target ?? '').trim()
    const name = String(item.name ?? '').trim()
    if (!target || !name || seenNames.has(name)) continue
    seenNames.add(name)
    validMentions.push({ target, name })
  }

  const parseChunk = (chunk) => {
    if (!chunk) return []
    const parsed = parseBase(chunk)
    return Array.isArray(parsed) ? parsed : [{ type: 'text', data: { text: chunk } }]
  }

  if (validMentions.length === 0) {
    return parseChunk(text)
  }

  // Sort longest name first so `@Alice Smith` matches before `@Alice`.
  validMentions.sort((a, b) => b.name.length - a.name.length)
  const lookup = new Map(validMentions.map((m) => [m.name, m]))
  const pattern = new RegExp(`@(${validMentions.map((m) => escapeRegExp(m.name)).join('|')})`, 'g')

  const segments = []
  let lastIndex = 0
  let match
  while ((match = pattern.exec(text)) !== null) {
    // Do not match inside legacy `[@name]` tokens.
    if (match.index > 0 && text[match.index - 1] === '[') continue
    if (match.index > lastIndex) {
      segments.push(...parseChunk(text.slice(lastIndex, match.index)))
    }
    const matchedName = match[1]
    const entry = lookup.get(matchedName)
    if (entry) {
      segments.push({ type: 'mention', data: { target: entry.target, name: entry.name } })
    }
    lastIndex = match.index + match[0].length
  }
  if (lastIndex < text.length) {
    segments.push(...parseChunk(text.slice(lastIndex)))
  }
  return segments
}

function readNonEmptyString(value) {
  if (value == null) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim()
  return ''
}

export function extractReplyMessageId(data) {
  if (!data || typeof data !== 'object') return null
  const raw = readNonEmptyString(data.message_id ?? data.messageId ?? data.id ?? data.replyTo)
  return raw || null
}

function safeImageThumbnailUrl(raw) {
  const value = readNonEmptyString(raw)
  if (!value) return null
  if (/^data:image\/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(value)) return value
  if (/^https?:\/\/\S+$/i.test(value)) return getMediaThumbnailUrl(value)
  return null
}

function extractSegmentImageUrl(seg) {
  if (!seg || typeof seg !== 'object' || seg.type !== 'image') return null
  const d = seg.data && typeof seg.data === 'object' ? seg.data : {}
  const media = d.media
  if (media && typeof media === 'object' && typeof media.value === 'string' && media.value.trim()) {
    if (media.kind === 'url') return safeImageThumbnailUrl(media.value)
    if (media.kind === 'base64' && typeof media.mime_type === 'string' && media.mime_type.trim()) {
      return safeImageThumbnailUrl(`data:${media.mime_type.trim()};base64,${media.value.trim()}`)
    }
  }
  return safeImageThumbnailUrl(d.url ?? d.src ?? d.file ?? d.href)
}

function extractFirstImageThumbnail(content) {
  if (!Array.isArray(content)) return null
  for (const seg of content) {
    const url = extractSegmentImageUrl(seg)
    if (url) return url
  }
  return null
}

/**
 * Resolve a `reply` / `quote` segment against already-loaded `channelMessages`.
 * Uses `senderName` / `summary` / `thumbnailUrl` from `data` when present, falling back to the matched local row.
 */
export function resolveReplyReference(data, messages, locale = 'zh-CN', summarize = () => '') {
  const d = data && typeof data === 'object' ? data : {}
  const messageId = extractReplyMessageId(d)
  const explicitSender = readNonEmptyString(d.senderName ?? d.sender_name ?? d.sender ?? d.from ?? d.source)
  const explicitSummary = readNonEmptyString(d.summary ?? d.text ?? d.preview ?? d.content ?? d.message)
  const explicitThumb = safeImageThumbnailUrl(d.thumbnailUrl ?? d.thumbnail ?? d.thumb ?? d.image)

  let matched = null
  if (messageId && Array.isArray(messages)) {
    matched = messages.find((m) => {
      if (!m || typeof m !== 'object') return false
      return (
        readNonEmptyString(m.id) === messageId ||
        readNonEmptyString(m.messageId) === messageId ||
        readNonEmptyString(m.platformMessageId) === messageId
      )
    }) ?? null
  }

  let senderName = explicitSender
  if (!senderName && matched) {
    senderName = matched.outgoing
      ? translate(locale, '我')
      : readNonEmptyString(matched.sender?.name ?? matched.sender?.id)
  }

  let summary = explicitSummary
  if (!summary && matched) {
    summary = readNonEmptyString(summarize(matched.content))
  }

  const thumbnailUrl = explicitThumb ?? (matched ? extractFirstImageThumbnail(matched.content) : null)

  return {
    messageId,
    rowId: matched?.id ?? null,
    found: Boolean(matched),
    senderName: senderName || translate(locale, '引用消息'),
    summary: summary || translate(locale, '原消息摘要不可用'),
    thumbnailUrl,
  }
}

/**
 * Build a `userId -> displayName` lookup map from loaded group members and senders seen in messages.
 * Group member card/nickname takes precedence over message sender names.
 */
export function buildMemberNameMap(members, messages) {
  const map = new Map()
  if (Array.isArray(messages)) {
    for (const m of messages) {
      if (!m || typeof m !== 'object' || m.outgoing) continue
      const uid = readNonEmptyString(m.sender?.id)
      const name = readNonEmptyString(m.sender?.name)
      if (uid && name && name !== uid) {
        map.set(uid, name)
      }
    }
  }
  if (Array.isArray(members)) {
    for (const m of members) {
      if (!m || typeof m !== 'object') continue
      const uid = readNonEmptyString(m.uid ?? m.user_id ?? m.id)
      const name = readNonEmptyString(m.card || m.nickname || m.name)
      if (uid && name && name !== uid) {
        map.set(uid, name)
      }
    }
  }
  return map
}

/**
 * Build a `userId -> 'owner' | 'admin'` lookup map from loaded group members.
 */
export function buildMemberRoleMap(members) {
  const map = new Map()
  if (!Array.isArray(members)) return map
  for (const m of members) {
    if (!m || typeof m !== 'object') continue
    const uid = readNonEmptyString(m.uid ?? m.user_id ?? m.id)
    const role = readNonEmptyString(m.role).toLowerCase()
    if (uid && (role === 'owner' || role === 'admin')) {
      map.set(uid, role)
    }
  }
  return map
}

/**
 * Resolve a mention's display name: keep explicit name when it differs from the raw target ID,
 * otherwise fall back to `memberNameMap.get(target)`, then to the raw target ID.
 */
export function resolveMentionName(target, explicitName, memberNameMap) {
  const cleanTarget = readNonEmptyString(target)
  const cleanExplicit = readNonEmptyString(explicitName)
  if (cleanExplicit && cleanExplicit !== cleanTarget) return cleanExplicit
  if (cleanTarget && memberNameMap && typeof memberNameMap.get === 'function') {
    const resolved = readNonEmptyString(memberNameMap.get(cleanTarget))
    if (resolved) return resolved
  }
  return cleanExplicit || cleanTarget
}

/**
 * True when a message consists solely of one or more renderable image segments
 * (ignoring empty whitespace text segments), so it can render without a double padded bubble frame.
 */
export function isImageOnlyContent(content) {
  if (!Array.isArray(content) || content.length === 0) return false
  let imageCount = 0
  for (const seg of content) {
    if (!seg || typeof seg !== 'object') return false
    if (seg.type === 'image') {
      const d = seg.data && typeof seg.data === 'object' ? seg.data : {}
      if (isUnsavedHistoryMedia('image', d)) return false
      imageCount += 1
      continue
    }
    if (seg.type === 'text') {
      const text = readNonEmptyString(seg.data?.text)
      if (!text) continue
    }
    return false
  }
  return imageCount > 0
}

export function safeExternalUrl(raw) {
  const value = readNonEmptyString(raw)
  if (!value) return null
  return /^https?:\/\/\S+$/i.test(value) ? value : null
}

export function extractCardMeta(data) {
  const d = data && typeof data === 'object' ? data : {}
  const title = readNonEmptyString(d.title ?? d.name ?? d.heading)
  const subtitle = readNonEmptyString(d.subtitle ?? d.sub_title)
  const description = readNonEmptyString(d.description ?? d.desc ?? d.summary ?? d.content ?? d.body ?? d.text)
  const image = safeExternalUrl(d.image ?? d.cover ?? d.thumb ?? d.thumbnail ?? d.icon)
  const url = safeExternalUrl(d.url ?? d.href ?? d.link ?? d.jumpUrl)
  const source = readNonEmptyString(d.source ?? d.app ?? d.site ?? d.footer)

  const fields = []
  if (Array.isArray(d.fields)) {
    for (const item of d.fields) {
      if (!item || typeof item !== 'object') continue
      const label = readNonEmptyString(item.label ?? item.name ?? item.key ?? item.title)
      const value = readNonEmptyString(item.value ?? item.text ?? item.content)
      if (label || value) fields.push({ label, value })
    }
  }

  return { title, subtitle, description, image, url, source, fields, domain: urlDomain(url), music: extractMusicMeta(d, url) }
}

/** Music services a share names (`platform`), as their listeners know them. */
const MUSIC_PLATFORM_LABELS = Object.freeze({
  qq: 'QQ音乐', netease: '网易云音乐', '163': '网易云音乐', kugou: '酷狗音乐', kuwo: '酷我音乐', migu: '咪咕音乐',
  spotify: 'Spotify', apple: 'Apple Music', youtube: 'YouTube Music',
})

/** The host a reader recognises (`www.` dropped); `''` for no or an unsafe address. */
export function urlDomain(url) {
  const safe = safeExternalUrl(url)
  if (!safe) return ''
  try { return new URL(safe).hostname.replace(/^www\./iu, '') } catch { return '' }
}

/**
 * A share that names a song (its file, artist or music service) is shown as a music card, like QQ's.
 * `null` for any other share or card.
 */
export function extractMusicMeta(data, url = safeExternalUrl(data?.url), musicSegment = false) {
  const d = data && typeof data === 'object' ? data : {}
  const audio = safeExternalUrl(d.audio ?? d.audioUrl ?? d.music_url)
  const artist = readNonEmptyString(d.artist ?? d.singer ?? d.author)
  // A OneBot `music` segment names its service in `data.type` (qq / 163 / custom).
  const platformKey = readNonEmptyString(d.platform ?? (musicSegment && d.type !== 'custom' ? d.type : '')).toLowerCase()
  if (!musicSegment && !audio && !artist && !platformKey) return null
  const platform = MUSIC_PLATFORM_LABELS[platformKey] ?? (platformKey || urlDomain(url ?? audio))
  return { artist, audio, platform }
}

/** A file segment's size: bytes → 「482.1 KB」; a value that is already text (「2.3 MB」) is kept. */
export function formatSegmentFileSize(value) {
  if (typeof value === 'string' && value.trim() && !/^\d+$/u.test(value.trim())) return value.trim()
  const bytes = Number(value)
  if (!Number.isFinite(bytes) || bytes < 0 || value === '' || value == null) return ''
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let size = bytes / 1024
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1 }
  return `${size >= 1000 ? Math.round(size) : size.toFixed(1).replace(/\.0$/u, '')} ${units[unit]}`
}

/** The file type badge: its extension in capitals (「PDF」) and a colour family. */
export function fileTypeBadge(name) {
  const match = /\.([a-z0-9]{1,5})$/iu.exec(readNonEmptyString(name))
  const ext = match ? match[1].toLowerCase() : ''
  const tone = /^(pdf)$/u.test(ext) ? 'red'
    : /^(doc|docx|txt|md|rtf|pages)$/u.test(ext) ? 'blue'
      : /^(xls|xlsx|csv|numbers)$/u.test(ext) ? 'green'
        : /^(ppt|pptx|key)$/u.test(ext) ? 'orange'
          : /^(zip|rar|7z|tar|gz|tgz)$/u.test(ext) ? 'violet'
            : /^(mp3|wav|flac|ogg|m4a|amr|silk|mp4|mov|mkv|webm|avi)$/u.test(ext) ? 'pink'
              : /^(png|jpe?g|gif|webp|svg|bmp|heic)$/u.test(ext) ? 'teal'
                : 'gray'
  return { label: ext ? ext.toUpperCase() : '', tone }
}

/** Segment types drawn as a standalone card: a message made only of them needs no bubble around them. */
const STANDALONE_CARD_TYPES = new Set(['share', 'card', 'forward', 'node', 'file', 'link', 'music', 'json', 'xml'])

export function isStandaloneCardContent(content) {
  if (!Array.isArray(content) || content.length === 0) return false
  let cards = 0
  for (const seg of content) {
    if (!seg || typeof seg !== 'object') return false
    if (seg.type === 'text' && !readNonEmptyString(seg.data?.text)) continue
    if (!STANDALONE_CARD_TYPES.has(seg.type)) return false
    cards += 1
  }
  return cards === 1
}

const URL_CANDIDATE_RE = /https?:\/\/[^\s<>，。！？；：（）【】《》「」『』、“”‘’…]+/gi
const FORBIDDEN_PRECEDING_SCHEME_RE = /(?:^|[\s([{"'])(?:javascript|data|vbscript|file):[^\s]*$/i
const TRAILING_PUNCT_CHARS = new Set(['.', ',', '!', '?', ';', ':', '"', "'", '`', '>', '}', '）', '】', '》', '，', '。', '！', '？', '；', '：'])

function countChar(str, ch) {
  let count = 0
  for (let i = 0; i < str.length; i += 1) {
    if (str[i] === ch) count += 1
  }
  return count
}

function trimTrailingUrlPunctuation(raw) {
  let candidate = raw
  while (candidate.length > 0) {
    const last = candidate[candidate.length - 1]
    if (last === ')') {
      if (countChar(candidate, ')') > countChar(candidate, '(')) {
        candidate = candidate.slice(0, -1)
        continue
      }
      break
    }
    if (last === ']') {
      if (countChar(candidate, ']') > countChar(candidate, '[')) {
        candidate = candidate.slice(0, -1)
        continue
      }
      break
    }
    if (TRAILING_PUNCT_CHARS.has(last)) {
      candidate = candidate.slice(0, -1)
      continue
    }
    break
  }
  return candidate
}

function isValidHttpUrl(raw) {
  if (!/^https?:\/\//i.test(raw)) return false
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    return Boolean(parsed.hostname)
  } catch {
    return false
  }
}

function pushTextToken(tokens, value) {
  if (!value) return
  const prev = tokens[tokens.length - 1]
  if (prev && prev.type === 'text') {
    prev.value += value
  } else {
    tokens.push({ type: 'text', value })
  }
}

/**
 * Split plain text into `{ type: 'text', value } | { type: 'link', href, label }` tokens.
 * Recognizes `http://` and `https://` URLs, strips trailing sentence punctuation with balanced
 * parentheses/brackets handling, and never linkifies `javascript:`, `data:`, or malformed schemes.
 */
export function tokenizeTextLinks(text) {
  if (typeof text !== 'string' || !text) return []
  const tokens = []
  URL_CANDIDATE_RE.lastIndex = 0
  let lastIndex = 0
  let match

  while ((match = URL_CANDIDATE_RE.exec(text)) !== null) {
    const start = match.index
    const rawMatch = match[0]
    const before = text.slice(0, start)

    // Reject URLs embedded inside an identifier (e.g. `foohttp://...`) or dangerous scheme payload.
    const prevChar = start > 0 ? text[start - 1] : ''
    if (/[A-Za-z0-9_]/.test(prevChar) || FORBIDDEN_PRECEDING_SCHEME_RE.test(before)) {
      continue
    }

    const cleaned = trimTrailingUrlPunctuation(rawMatch)
    if (!isValidHttpUrl(cleaned)) {
      continue
    }

    if (start > lastIndex) {
      pushTextToken(tokens, text.slice(lastIndex, start))
    }
    tokens.push({ type: 'link', href: cleaned, label: cleaned })
    lastIndex = start + cleaned.length
  }

  if (lastIndex < text.length) {
    pushTextToken(tokens, text.slice(lastIndex))
  }
  return tokens
}

export const BUTTON_GROUP_SEGMENT_TYPES = new Set(['button', 'buttons', 'button_group', 'action_row', 'keyboard'])

export function isButtonSegmentType(type) {
  return typeof type === 'string' && BUTTON_GROUP_SEGMENT_TYPES.has(type)
}

function normalizeButtonVariant(rawStyle, hasUrl) {
  if (typeof rawStyle === 'number') {
    if (rawStyle === 1) return 'primary'
    if (rawStyle === 4) return 'danger'
    if (rawStyle === 5) return 'link'
    return hasUrl ? 'link' : 'secondary'
  }
  const style = readNonEmptyString(rawStyle).toLowerCase()
  if (style === 'primary' || style === 'accent' || style === 'brand' || style === 'blue') return 'primary'
  if (style === 'danger' || style === 'destructive' || style === 'error' || style === 'red') return 'danger'
  if (style === 'link' || style === 'url') return 'link'
  if (style === 'secondary' || style === 'default' || style === 'outline' || style === 'subtle' || style === 'gray' || style === 'grey') {
    return 'secondary'
  }
  return hasUrl ? 'link' : 'secondary'
}

/**
 * Normalize a single interactive button payload from any Zhin adapter shape
 * (QQ official, Telegram inline keyboard, Discord action row, Slack actions, Lark/WeCom, Sandbox).
 */
export function normalizeButtonItem(raw) {
  if (!raw || typeof raw !== 'object') return null
  const renderData = raw.render_data && typeof raw.render_data === 'object' ? raw.render_data : null
  const actionObj = raw.action && typeof raw.action === 'object' ? raw.action : null

  const url = safeExternalUrl(
    raw.url ??
      raw.href ??
      raw.link ??
      (actionObj && actionObj.type === 0 ? actionObj.data : undefined),
  )

  const callbackData =
    readNonEmptyString(
      raw.callbackData ??
        raw.callback_data ??
        raw.data ??
        raw.custom_id ??
        raw.customId ??
        raw.value ??
        (typeof raw.action === 'string' ? raw.action : undefined) ??
        (actionObj && actionObj.type !== 0 ? actionObj.data : undefined) ??
        raw.id,
    ) || null

  const label = readNonEmptyString(
    raw.label ??
      raw.text ??
      raw.title ??
      raw.name ??
      renderData?.label ??
      callbackData ??
      url,
  )
  if (!label) return null

  const id = readNonEmptyString(raw.id ?? raw.custom_id ?? raw.customId ?? callbackData ?? url ?? label)
  const rawStyle = raw.style ?? raw.variant ?? renderData?.style ?? (typeof raw.type === 'string' ? raw.type : undefined)
  const variant = normalizeButtonVariant(rawStyle, Boolean(url))
  const disabled = Boolean(raw.disabled)

  return {
    id,
    label,
    variant,
    url,
    callbackData,
    disabled,
  }
}

function normalizeButtonRowList(items) {
  if (!Array.isArray(items)) return []
  const row = []
  for (const item of items) {
    const normalized = normalizeButtonItem(item)
    if (normalized) row.push(normalized)
  }
  return row
}

/**
 * Extract 2D rows of normalized buttons from `button`, `buttons`, `button_group`, `action_row`, or `keyboard`.
 */
export function extractButtonRows(seg) {
  if (!seg || typeof seg !== 'object' || !isButtonSegmentType(seg.type)) return []
  const d = seg.data && typeof seg.data === 'object' ? seg.data : {}

  if (seg.type === 'button') {
    const item = normalizeButtonItem(d)
    return item ? [[item]] : []
  }

  const rows = []
  const rawRows = d.rows ?? d.inline_keyboard ?? d.keyboard
  if (Array.isArray(rawRows)) {
    for (const rowEntry of rawRows) {
      if (Array.isArray(rowEntry)) {
        const normalizedRow = normalizeButtonRowList(rowEntry)
        if (normalizedRow.length > 0) rows.push(normalizedRow)
      } else if (rowEntry && typeof rowEntry === 'object') {
        const nested = rowEntry.buttons ?? rowEntry.items ?? rowEntry.components ?? rowEntry.actions
        if (Array.isArray(nested)) {
          const normalizedRow = normalizeButtonRowList(nested)
          if (normalizedRow.length > 0) rows.push(normalizedRow)
        } else {
          const single = normalizeButtonItem(rowEntry)
          if (single) rows.push([single])
        }
      }
    }
    if (rows.length > 0) return rows
  }

  const flat = d.buttons ?? d.items ?? d.components ?? d.actions
  if (Array.isArray(flat)) {
    const normalizedRow = normalizeButtonRowList(flat)
    if (normalizedRow.length > 0) return [normalizedRow]
  }

  const fallbackSingle = normalizeButtonItem(d)
  return fallbackSingle ? [[fallbackSingle]] : []
}

/**
 * Produce a concise human-readable summary for any button/keyboard segment.
 */
export function summarizeButtonSegment(seg, locale = 'zh-CN') {
  const rows = extractButtonRows(seg)
  const labels = rows.flat().map((btn) => btn.label).filter(Boolean)
  if (labels.length === 0) return translate(locale, '[按钮]')
  if (labels.length === 1) return translate(locale, '[按钮] {0}', [labels[0]])
  const shown = labels.slice(0, 3).join(' / ')
  const suffix = labels.length > 3 ? ` +${labels.length - 3}` : ''
  return translate(locale, '[按钮] {0}', [`${shown}${suffix}`])
}
