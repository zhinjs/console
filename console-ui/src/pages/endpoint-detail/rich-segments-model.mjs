import { translate } from '../../i18n/locale.mjs'
import { getQqImageThumbnailUrl } from './qq-image-url.mjs'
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
  if (/^https?:\/\/\S+$/i.test(value)) return getQqImageThumbnailUrl(value)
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

  return { title, subtitle, description, image, url, source, fields }
}
