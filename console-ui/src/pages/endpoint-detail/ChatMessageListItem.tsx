import { memo } from 'react'
import { useI18n } from '../../i18n'
import type { ChatRow } from './types'
import { ChatMessageRow, type MessageDraftReference } from './ChatMessageRow'
import type { MemberMenuItems, MemberRoleKind } from './MemberPanel'
import type { ReactionOption } from './message-actions-model.mjs'
import { reactionChips, type MessageReaction } from './message-reactions-model.mjs'

/** What every row of the open conversation shares; keep its identity while nothing in it changes. */
export interface ChatMessageListContext {
  endpointId: string
  groupChat: boolean
  showSenderName: boolean
  selfAvatar: string | null
  selfName: string
  developerMode: boolean
  nativeQuote: boolean
  qqFaces: boolean
  reactions?: readonly ReactionOption[]
  memberMenuItems: MemberMenuItems
  onReact: (message: ChatRow, emoji: string) => void
  onRecall: (message: ChatRow, own: boolean, senderName: string) => void
  onDismiss: (id: string) => void
  onRestore: (id: string) => void
  onMention?: (mention: { target: string; name: string }) => void
  onQuote: (ref: MessageDraftReference) => void
  onForward: (ref: MessageDraftReference) => void
}

interface ChatMessageListItemProps {
  message: ChatRow
  /** Text of the time line above the row; absent when there is none. */
  timeLine?: string
  own: boolean
  recalled: boolean
  recallable: boolean
  continued: boolean
  highlighted: boolean
  /** The sender's group role; undefined when it is not known. */
  senderRole?: MemberRoleKind
  senderAvatar: string | null
  /** The message has an id on the platform, so it can be reacted to. */
  reactable: boolean
  messageReactions?: readonly MessageReaction[]
  context: ChatMessageListContext
}

/**
 * One message with its time line. Memoized: a conversation holds up to 500 rows, and typing in the
 * composer or one arriving message must render only the rows it changes. Every prop is therefore a
 * plain value or an object whose identity is kept by the workspace.
 */
export const ChatMessageListItem = memo(function ChatMessageListItem({ message, timeLine, own, recalled, recallable, continued, highlighted, senderRole, senderAvatar, reactable, messageReactions, context }: ChatMessageListItemProps) {
  const i18n = useI18n()
  const senderId = message.sender?.id ? String(message.sender.id) : ''
  const senderLabel = message.sender?.name || senderId
  return (
    <>
      {timeLine ? <div className="im-date-pill">{timeLine}</div> : null}
      {recalled ? (
        <div className="im-date-pill" role="status">
          {own ? i18n.t('你撤回了一条消息') : i18n.t('你撤回了「{0}」的一条消息', [senderLabel])}
        </div>
      ) : (
        <ChatMessageRow
          message={message}
          avatars={{ sender: senderAvatar, self: context.selfAvatar, selfName: context.selfName }}
          showSenderName={context.showSenderName}
          memberMenu={!message.outgoing && context.groupChat && senderId ? context.memberMenuItems(senderId, senderLabel, senderRole ?? 'unknown') : undefined}
          developerMode={context.developerMode}
          continued={continued}
          highlighted={highlighted}
          senderRole={senderRole === 'owner' || senderRole === 'admin' ? senderRole : undefined}
          reactions={reactable ? context.reactions : undefined}
          reactionCounts={reactionChips(messageReactions, context.endpointId)}
          qqFaces={context.qqFaces}
          onReact={(emoji) => context.onReact(message, emoji)}
          onRecall={recallable ? () => context.onRecall(message, own, senderLabel) : undefined}
          onDismiss={context.onDismiss}
          onRestore={context.onRestore}
          nativeQuote={context.nativeQuote}
          onMention={context.onMention}
          onQuote={context.onQuote}
          onForward={context.onForward}
        />
      )}
    </>
  )
})
