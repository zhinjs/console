import { useCallback, useEffect, useMemo, useState } from 'react'
import { CONSOLE_PUSH } from '../../contracts/zhin-console'
import { getConsoleTransport } from '../../utils/console-client'
import {
  applyReactionChange,
  readReactionPush,
  type MessageReaction,
  type MessageReactionChange,
} from './message-reactions-model.mjs'
import type { InboxMessageRow, SidebarSelection } from './types'

/** Changes kept per message on top of the history (oldest dropped first). */
const MAX_CHANGES_PER_MESSAGE = 50

/**
 * Reactions of the open conversation's messages: the Host's history set with the live
 * `message.reaction` pushes and the account's own reactions replayed on top. Only the changes
 * are kept, so a reloaded or newly paged history is always the base; replaying a change the
 * history already holds changes nothing (each emoji keeps who reacted).
 */
export function useMessageReactions({ adapter, endpointId, selection, inboxMessages }: {
  adapter: string | undefined
  endpointId: string | undefined
  selection: SidebarSelection | null
  inboxMessages: readonly InboxMessageRow[]
}) {
  const channelType = selection?.type === 'channel' ? selection.channelType : undefined
  const channelId = selection?.type === 'channel' ? selection.id : undefined
  const parentId = selection?.type === 'channel' ? selection.parent?.id ?? '' : ''
  const [changes, setChanges] = useState<ReadonlyMap<string, readonly MessageReactionChange[]>>(() => new Map())

  useEffect(() => { setChanges(new Map()) }, [adapter, endpointId, channelType, channelId, parentId])

  const history = useMemo(() => {
    const map = new Map<string, MessageReaction[]>()
    for (const row of inboxMessages) {
      if (row.reactions?.length && row.platformMessageId) map.set(row.platformMessageId, row.reactions)
    }
    return map
  }, [inboxMessages])

  const applyReaction = useCallback((messageId: string, change: MessageReactionChange) => {
    setChanges((prev) => {
      const map = new Map(prev)
      map.set(messageId, [...(prev.get(messageId) ?? []), change].slice(-MAX_CHANGES_PER_MESSAGE))
      return map
    })
  }, [])

  useEffect(() => {
    if (!adapter || !endpointId || !channelType || !channelId) return
    return getConsoleTransport().onConsoleEvent(CONSOLE_PUSH.MESSAGE_REACTION, (event) => {
      const push = readReactionPush(event.data)
      if (!push || push.adapter !== adapter || push.endpointKey !== endpointId
        || push.channelType !== channelType || push.channelId !== channelId
        || (push.parent?.id ?? '') !== parentId) return
      applyReaction(push.messageId, { reaction: push.reaction, operation: push.operation, ...(push.actor ? { actor: push.actor } : {}) })
    })
  }, [adapter, endpointId, channelType, channelId, parentId, applyReaction])

  // Replayed once per change, so an unchanged message keeps the same list (its row is memoized).
  const changed = useMemo(() => new Map([...changes].map(([messageId, pending]) =>
    [messageId, pending.reduce<MessageReaction[]>((list, change) => applyReactionChange(list, change), history.get(messageId) ?? [])] as const)), [history, changes])
  const reactionsFor = useCallback((messageId: string | undefined): readonly MessageReaction[] | undefined =>
    messageId ? changed.get(messageId) ?? history.get(messageId) : undefined, [history, changed])

  return { reactionsFor, applyReaction }
}
