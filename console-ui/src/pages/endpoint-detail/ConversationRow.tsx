import { useI18n } from '../../i18n'
import { cn } from '@zhin.js/ui'
import { formatConversationTime } from './date-utils'
import { conversationAvatarStyle } from './conversation-avatar'
import { ChatAvatar } from './ChatAvatar'
import { conversationAvatarUrl } from './chat-avatar-model.mjs'
import { Pin } from 'lucide-react'
import { ChatContextMenu, type ChatMenuItem } from './ChatContextMenu'
import type { ConversationEntry } from './types'

interface ConversationRowProps {
  entry: ConversationEntry
  active: boolean
  onSelect: () => void
  /** Adapter of the account, for the conversation's picture (chat-avatar-model). */
  adapter?: string
  /** Right-click (long-press) menu of the row: 置顶, 标为已读, 会话设置, 删除…. */
  menu?: readonly ChatMenuItem[]
}

export function ConversationRow({ entry, active, onSelect, adapter, menu = [] }: ConversationRowProps) {
  const i18n = useI18n()
  const timeLabel = entry.lastMessageAt ? formatConversationTime(entry.lastMessageAt, i18n.locale) : ''
  const preview = entry.lastMessagePreview?.trim()

  return (
    <ChatContextMenu items={menu} label={i18n.t('{0} 的操作', [entry.name])}>
      {({ menuButton, Trigger }) => (
    <div className="im-conversation-row-wrap">
    <Trigger asChild>
    <div
      role="button"
      tabIndex={0}
      className={cn('im-conversation-row', active && 'active', entry.pinned && 'is-pinned')}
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
        src={adapter ? conversationAvatarUrl(adapter, entry.channelType, entry.id, entry.avatar) : (entry.avatar ?? null)}
        className="im-conversation-avatar shrink-0"
        style={conversationAvatarStyle(`${entry.channelType}:${entry.id}`, entry.channelType)}
      />
      <div className="im-conversation-body">
        <div className="im-conversation-title-row">
          <span className="im-conversation-name">{entry.name}</span>
          {entry.pinned ? <Pin className="im-conversation-pin" aria-label={i18n.t('已置顶')} /> : null}
          {timeLabel ? <span className="im-conversation-time">{timeLabel}</span> : null}
        </div>
        <div className="im-conversation-preview-row">
          {preview ? (
            <span className="im-conversation-preview">{preview}</span>
          ) : (
            <span className="im-conversation-preview im-conversation-preview--empty">{entry.previewUnread ? i18n.t("无法读取预览，打开会话查看") : i18n.t("暂无消息")}</span>
          )}
          {entry.unreadCount > 0 ? (
            <span className="im-conversation-unread">
              {entry.unreadCount > 99 ? '99+' : entry.unreadCount}
            </span>
          ) : null}
        </div>
      </div>
    </div>
    </Trigger>
    {menuButton}
    </div>
      )}
    </ChatContextMenu>
  )
}
