import { hasConsolePermission } from '../../utils/console-access.mjs'

/** Most `inbox.recent` returns, over every account of the Host. */
const RECENT_LIMIT = 100

/** An `inbox.recent` message as the `unified_inbox_message` row it was read from. */
function messageRow(message) {
  const channel = message.channel ?? {}
  return {
    channel_id: String(channel.id ?? ''),
    channel_type: String(channel.type ?? ''),
    channel_name: channel.name ?? null,
    channel_parent_type: channel.parent?.type ?? null,
    channel_parent_id: channel.parent?.id ?? null,
    sender_name: message.sender?.name ?? null,
    content: message.content,
    created_at: Number(message.timestamp ?? 0),
  }
}

/**
 * The latest stored messages of one account, for the conversation list. The table read needs
 * `ops.database.read`, which chat roles such as operator do not have: they read `inbox.recent`
 * (`endpoint.view`) instead. That covers fewer messages, so `complete` says whether a conversation
 * without a row really has no messages.
 */
export async function readInboxRows(request, { adapter, endpointId, pageSize }) {
  if (hasConsolePermission('ops.database.read')) {
    try {
      const result = await request({
        type: 'db:select',
        table: 'unified_inbox_message',
        page: 1,
        pageSize,
        where: { adapter, endpoint_id: endpointId },
        orderBy: { column: 'created_at', direction: 'desc' },
      })
      const rows = result?.rows ?? []
      return { rows, complete: !(Number(result?.total) > rows.length) }
    } catch {
      // The Host refused the table read, or keeps no inbox: ask for the recent messages.
    }
  }
  try {
    const result = await request({ type: 'inbox.recent', limit: RECENT_LIMIT })
    if (!Array.isArray(result?.messages)) return { rows: [], complete: false }
    return {
      rows: result.messages.filter(message => message?.adapter === adapter && message.endpointKey === endpointId).map(messageRow),
      complete: result.inboxEnabled !== false && result.messages.length < RECENT_LIMIT,
    }
  } catch {
    return { rows: [], complete: false }
  }
}
