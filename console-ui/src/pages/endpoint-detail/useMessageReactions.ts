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

/**
 * Reactions of the open conversation's messages: the Host's history set, plus live
 * `message.reaction` pushes and the account's own reactions applied on top.
 */
export function useMessageReactions({ adapter, endpointId, selection, inboxMessages }: {
  adapter: string | undefined
  endpointId: string | undefined
  selection: SidebarSelection | null
  inboxMessages: readonly InboxMessageRow[]
}) {
  const channelType = selection?.type === 'channel' ? selection.channelType : undefined
  const channelId = selection?.type === 'channel' ? selection.id : undefined
  const [live, setLive] = useState<ReadonlyMap<string, MessageReaction[]>>(() => new Map())

  useEffect(() => { setLive(new Map()) }, [adapter, endpointId, channelType, channelId])

  const history = useMemo(() => {
    const map = new Map<string, MessageReaction[]>()
    for (const row of inboxMessages) {
      if (row.reactions?.length && row.platformMessageId) map.set(row.platformMessageId, row.reactions)
    }
    return map
  }, [inboxMessages])

  const apply = useCallback((messageId: string, change: MessageReactionChange) => {
    setLive((prev) => {
      const base = prev.get(messageId) ?? history.get(messageId)
      const next = applyReactionChange(base, change)
      if (next === base && prev.has(messageId)) return prev
      const map = new Map(prev)
      map.set(messageId, next)
      return map
    })
  }, [history])

  useEffect(() => {
    if (!adapter || !endpointId || !channelType || !channelId) return
    return getConsoleTransport().onConsoleEvent(CONSOLE_PUSH.MESSAGE_REACTION, (event) => {
      const push = readReactionPush(event.data)
      if (!push || push.adapter !== adapter || push.endpointKey !== endpointId
        || push.channelType !== channelType || push.channelId !== channelId) return
      apply(push.messageId, push)
    })
  }, [adapter, endpointId, channelType, channelId, apply])

  const reactionsFor = useCallback(
    (messageId: string | undefined): readonly MessageReaction[] | undefined =>
      messageId ? live.get(messageId) ?? history.get(messageId) : undefined,
    [live, history],
  )

  return { reactionsFor, applyReaction: apply }
}
