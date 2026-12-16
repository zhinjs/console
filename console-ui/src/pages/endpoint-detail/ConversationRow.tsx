import { useI18n } from '../../i18n'
import { cn } from '@zhin.js/console-ui'
import { formatConversationTime } from './date-utils'
import { conversationAvatarStyle } from './conversation-avatar'
import { ChatAvatar } from './ChatAvatar'
import { conversationAvatarUrl } from './chat-avatar-model.mjs'
import type { ConversationEntry } from './types'

interface ConversationRowProps {
  entry: ConversationEntry
  active: boolean
  onSelect: () => void
  /** Adapter of the account, for the conversation's picture (chat-avatar-model). */
  adapter?: string
}

export function ConversationRow({ entry, active, onSelect, adapter }: ConversationRowProps) {
  const i18n = useI18n()
  const timeLabel = entry.lastMessageAt ? formatConversationTime(entry.lastMessageAt, i18n.locale) : ''
  const preview = entry.lastMessagePreview?.trim()

  return (
    <div
      role="button"
      tabIndex={0}
      className={cn('im-conversation-row', active && 'active')}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
    >
      <ChatAvatar
        name={entry.name}
        src={adapter ? conversationAvatarUrl(adapter, entry.channelType, entry.id) : null}
        className="im-conversation-avatar shrink-0"
        style={conversationAvatarStyle(`${entry.channelType}:${entry.id}`, entry.channelType)}
      />
      <div className="im-conversation-body">
        <div className="im-conversation-title-row">
          <span className="im-conversation-name">{entry.name}</span>
          {timeLabel ? <span className="im-conversation-time">{timeLabel}</span> : null}
        </div>
        <div className="im-conversation-preview-row">
          {preview ? (
            <span className="im-conversation-preview">{preview}</span>
          ) : (
            <span className="im-conversation-preview im-conversation-preview--empty">{i18n.t("暂无消息")}</span>
          )}
          {entry.unreadCount > 0 ? (
            <span className="im-conversation-unread">
              {entry.unreadCount > 99 ? '99+' : entry.unreadCount}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  )
}
