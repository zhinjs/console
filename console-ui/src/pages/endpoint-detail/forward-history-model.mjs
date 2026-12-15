/**
 * Pure model for interactive `[聊天记录]` (forward / node) segments and `endpoint.resolve_forward` RPC.
 */

function asText(value) {
  if (value == null) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

function normalizeEntryContent(raw) {
  if (Array.isArray(raw)) {
    return raw.filter((item) => item && typeof item === 'object' && typeof item.type === 'string')
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return []
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        return parsed.filter((item) => item && typeof item === 'object' && typeof item.type === 'string')
      }
    } catch {
      /* plain text */
    }
    return [{ type: 'text', data: { text: raw } }]
  }
  return []
}

function summarizeEntry(content) {
  const parts = content.map((seg) => {
    const d = seg?.data ?? {}
    if (seg.type === 'text') return asText(d.text)
    if (seg.type === 'markdown' || seg.type === 'md') return asText(d.text ?? d.content)
    if (seg.type === 'at') return `@${asText(d.name ?? d.qq ?? d.id)}`
    if (seg.type === 'image') return '[图片]'
    if (seg.type === 'video') return '[视频]'
    if (seg.type === 'audio' || seg.type === 'record' || seg.type === 'voice') return '[语音]'
    if (seg.type === 'file') return `[文件] ${asText(d.name ?? d.filename)}`.trim()
    if (seg.type === 'forward' || seg.type === 'node') return '[聊天记录]'
    if (seg.type === 'face' || seg.type === 'emoji') return '[表情]'
    return `[${seg.type}]`
  })
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

export function normalizeForwardEntry(raw, index = 0) {
  if (!raw || typeof raw !== 'object') return null
  // Unwrap OneBot / ICQQ node wrapper `{ type: 'node', data: { ... } }` if nested.
  const node = raw.type === 'node' && raw.data && typeof raw.data === 'object' ? raw.data : raw
  const senderObj = node.sender && typeof node.sender === 'object' ? node.sender : null
  const actorObj = node.actor && typeof node.actor === 'object' ? node.actor : null
  const senderId = asText(senderObj?.id ?? actorObj?.id ?? node.user_id ?? node.senderId ?? node.sender_id ?? node.uin)
  const senderName =
    asText(senderObj?.name) ||
    asText(senderObj?.nickname) ||
    asText(actorObj?.displayName) ||
    asText(actorObj?.name) ||
    asText(node.nickname ?? node.senderName ?? node.sender_name ?? node.name) ||
    senderId ||
    `#${index + 1}`

  const rawTs = node.timestamp ?? node.time ?? node.createdAt
  let timestamp
  if (typeof rawTs === 'number' && Number.isFinite(rawTs)) {
    // Convert unix seconds to ms if obviously in seconds.
    timestamp = rawTs > 0 && rawTs < 1e12 ? rawTs * 1000 : rawTs
  } else if (typeof rawTs === 'string' && rawTs.trim()) {
    const parsed = Number(rawTs)
    if (Number.isFinite(parsed)) timestamp = parsed > 0 && parsed < 1e12 ? parsed * 1000 : parsed
    else {
      const ms = Date.parse(rawTs)
      if (Number.isFinite(ms)) timestamp = ms
    }
  }

  const preferred =
    Array.isArray(node.segments) && node.segments.length > 0
      ? node.segments
      : node.content ?? node.message ?? node.text ?? ''
  const content = normalizeEntryContent(preferred)

  return {
    id: asText(node.id ?? node.messageId ?? node.message_id) || `forward-entry-${index}`,
    senderName,
    ...(senderId ? { senderId } : {}),
    ...(timestamp !== undefined ? { timestamp } : {}),
    content: content.length ? content : [{ type: 'text', data: { text: asText(node.summary ?? node.preview) || '[空消息]' } }],
  }
}

export function normalizeForwardResponse(response) {
  const list = Array.isArray(response)
    ? response
    : Array.isArray(response?.entries)
      ? response.entries
      : Array.isArray(response?.messages)
        ? response.messages
        : Array.isArray(response?.data)
          ? response.data
          : []
  return list.map((item, idx) => normalizeForwardEntry(item, idx)).filter(Boolean)
}

export function extractForwardMeta(data) {
  const d = data && typeof data === 'object' ? data : {}
  const title = asText(d.title ?? d.source ?? d.senderName ?? d.sender_name ?? d.from) || '聊天记录'
  const forwardId = asText(d.forward_id ?? d.forwardId ?? d.resid ?? d.id) || undefined

  let rawInline = []
  if (Array.isArray(d.entries) && d.entries.length > 0) rawInline = d.entries
  else if (Array.isArray(d.messages) && d.messages.length > 0) rawInline = d.messages
  else if (Array.isArray(d.content) && d.content.length > 0 && d.content.every((x) => x && typeof x === 'object')) {
    rawInline = d.content
  }
  const inlineEntries = rawInline.map((item, idx) => normalizeForwardEntry(item, idx)).filter(Boolean)

  const previewLines = []
  if (inlineEntries.length > 0) {
    for (const entry of inlineEntries.slice(0, 3)) {
      const text = summarizeEntry(entry.content)
      previewLines.push(text ? `${entry.senderName}: ${text}` : entry.senderName)
    }
  } else if (Array.isArray(d.preview)) {
    for (const line of d.preview.slice(0, 3)) {
      const text = asText(line)
      if (text) previewLines.push(text)
    }
  } else {
    const summaryText = asText(d.preview ?? d.summary ?? d.text ?? (typeof d.content === 'string' ? d.content : ''))
    if (summaryText) {
      for (const line of summaryText.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 3)) {
        previewLines.push(line)
      }
    }
  }

  const explicitCount = Number(d.count)
  const count =
    inlineEntries.length > 0
      ? inlineEntries.length
      : Number.isFinite(explicitCount) && explicitCount > 0
        ? explicitCount
        : undefined

  return {
    title,
    forwardId,
    inlineEntries,
    previewLines,
    count,
  }
}
