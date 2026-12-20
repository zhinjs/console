import { translate } from '../../i18n/locale.mjs'
import { useI18n } from '../../i18n'
import { AlertTriangle, AtSign, Check, CircleHelp, Code, Copy, Forward, Loader2, Quote, RotateCcw, SmilePlus, Stethoscope, Undo2, X } from 'lucide-react'
import { cn } from '@zhin.js/console-ui'
import type { ChatRow } from './types'
import { RenderingDiagnostics } from './RenderingDiagnostics'
import { MessageBody, messageContentSummary, messageCopyMedia, messageCopyText, messageCopyTextWithoutMedia } from './MessageBody'
import { rememberCopiedMessage } from './message-clipboard-model.mjs'
import { MessageDiagnosticsAction, RawMessageDataAction } from './MessageDiagnostics'
import { useToast } from '../../components/toast'
import { TEXT_REFERENCE_SUMMARY_LIMIT, copyMessageSummary } from './message-reference-model.mjs'
import { DELIVERY_COPY, type DeliveryState } from './chat-workspace-model.mjs'
import { ChatAvatar } from './ChatAvatar'
import { ChatContextMenu, type ChatMenuItem } from './ChatContextMenu'
import { hasConsolePermission } from '../../utils/console-access.mjs'
import { isImageOnlyContent, isStandaloneCardContent } from './rich-segments-model.mjs'
import { ReactionPickerDialog } from './ReactionPickerDialog'
import type { ReactionOption } from './message-actions-model.mjs'
import { reactionText, type MessageReactionChip } from './message-reactions-model.mjs'

export interface MessageDraftReference {
  id: string
  senderName: string
  summary: string
  /** Platform message id, when the row has one. */
  platformId?: string
  /** Taken as a native quote-reply (see message-reference-model). */
  native?: boolean
}

interface ChatMessageRowProps {
  message: ChatRow
  onQuote: (ref: MessageDraftReference) => void
  /** The conversation kind sends native quote-replies (Host `kinds[kind].quote`). */
  nativeQuote?: boolean
  onForward: (ref: MessageDraftReference) => void
  /** Same sender shortly after the previous row: the name / time line is left out. */
  continued?: boolean
  /** Remove a failed or unknown local bubble. */
  onDismiss?: (id: string) => void
  /** Put an unknown send's text back into the box. */
  onRestore?: (id: string) => void
  /** Briefly highlight this row when jumped to from a reply quote. */
  highlighted?: boolean
  /** Insert an @mention for this message's sender into the composer. */
  onMention?: (mention: { target: string; name: string }) => void
  /** Optional group role badge ('owner' | 'admin') for incoming messages. */
  senderRole?: 'owner' | 'admin'
  /** Developer mode reveals delivery diagnostics inside outgoing bubbles and raw segment JSON inspector. */
  developerMode?: boolean
  /** Pictures of the sender and of the account itself. */
  avatars?: ChatMessageRowAvatars
  /** Group chats name every sender above the bubble; a private chat does not (QQ). */
  showSenderName?: boolean
  /** Right-click menu of the sender's avatar (group member actions). */
  memberMenu?: readonly ChatMenuItem[]
  /** 回应: the reaction vocabulary (empty = any emoji); absent where the account cannot react here. */
  reactions?: readonly ReactionOption[]
  /** Reaction values are QQ face ids (drawn as the face). */
  qqFaces?: boolean
  onReact?: (emoji: string) => void
  /** Reactions under the bubble (QQ: face and count, the account's own highlighted). */
  reactionCounts?: readonly MessageReactionChip[]
  /** 撤回: present only where the account may recall this message (platform, role, time window). */
  onRecall?: () => void
}

/** QQ-style reaction chips: clicking one you have not chosen adds the same reaction. */
function ReactionChips({ chips, options, qqFaces, onReact }: {
  chips: readonly MessageReactionChip[]
  options?: readonly ReactionOption[]
  qqFaces: boolean
  onReact?: (emoji: string) => void
}) {
  const i18n = useI18n()
  return (
    <div className="im-reactions" role="group" aria-label={i18n.t('回应')}>
      {chips.map((chip) => {
        const label = options?.find((option) => option.value === chip.emoji)?.label || reactionText(chip.emoji)
        const who = chip.mine ? [i18n.t('我'), ...chip.names] : chip.names
        const title = who.length
          ? i18n.t('{0} 回应了 {1}', [who.join(i18n.t('、')), label])
          : i18n.t('{0} 人回应了 {1}', [String(chip.count), label])
        const canAdd = Boolean(onReact) && !chip.mine
        return (
          <button
            key={chip.emoji}
            type="button"
            className={cn('im-reaction-chip', chip.mine && 'is-mine')}
            title={title}
            aria-label={title}
            aria-pressed={chip.mine}
            disabled={!canAdd}
            onClick={canAdd ? () => onReact!(chip.emoji) : undefined}
          >
            {qqFaces && /^\d+$/u.test(chip.emoji)
              ? <img src={`https://face.viki.moe/apng/${chip.emoji}.png`} alt={label} className="im-reaction-face" referrerPolicy="no-referrer" />
              : <span className="im-reaction-emoji">{reactionText(chip.emoji)}</span>}
            <span className="im-reaction-count">{chip.count}</span>
          </button>
        )
      })}
    </div>
  )
}

const DELIVERY_ICONS: Record<DeliveryState, typeof Check> = { sending: Loader2, sent: Check, accepted: Check, unknown: CircleHelp, failed: AlertTriangle }

/** What the send receipt says about a message sent from this Console; nothing more is claimed. */
function DeliveryStatus({ message, onDismiss, onRestore }: { message: ChatRow; onDismiss?: (id: string) => void; onRestore?: (id: string) => void }) {
  const i18n = useI18n()
  const state = message.delivery
  if (!state) return null
  const Icon = DELIVERY_ICONS[state]
  const copy = DELIVERY_COPY[state]
  const problem = state === 'failed' || state === 'unknown'
  return (
    <div className={cn('im-delivery', `im-delivery--${state}`)} role={problem ? 'alert' : undefined}>
      <div className="im-delivery-line">
        <span className="im-delivery-state" title={i18n.t(copy.title)}>
          <Icon className={cn('size-3.5', state === 'sending' && 'animate-spin')} aria-hidden />
          {i18n.t(copy.label)}
        </span>
        {state === 'unknown' && message.restorable && onRestore ? (
          <button type="button" className="im-delivery-action" onClick={() => onRestore(message.id)}>
            <Undo2 className="size-3.5" aria-hidden />{i18n.t("核对后放回输入框")}
          </button>
        ) : null}
        {problem && onDismiss ? (
          <button type="button" className="im-delivery-action" onClick={() => onDismiss(message.id)} aria-label={i18n.t("移除这条提示")} title={i18n.t("移除这条提示")}>
            <X className="size-3.5" aria-hidden />
          </button>
        ) : null}
      </div>
      {problem ? <p className="im-delivery-detail">{state === 'unknown' ? i18n.t(copy.title) : message.failure || i18n.t(copy.title)}</p> : null}
    </div>
  )
}

function senderNameOf(message: ChatRow, locale: 'zh-CN' | 'en' = 'zh-CN'): string {
  if (message.outgoing) return translate(locale, "我")
  return message.sender?.name || message.sender?.id || translate(locale, "未知")
}

export function toDraftReference(message: ChatRow, locale: 'zh-CN' | 'en' = 'zh-CN'): MessageDraftReference {
  return {
    id: message.messageId ?? message.id,
    ...(message.messageId ? { platformId: message.messageId } : {}),
    senderName: senderNameOf(message, locale),
    summary: messageContentSummary(message.content, TEXT_REFERENCE_SUMMARY_LIMIT, locale) || translate(locale, "[空消息]"),
  }
}

export interface ChatMessageRowAvatars {
  /** Address of the sender's picture (`chat-avatar-model`); initials when absent or broken. */
  sender?: string | null
  /** The account's own picture, for messages sent by it. */
  self?: string | null
  /** The account's display name, for its own messages' initials. */
  selfName?: string
}

export function ChatMessageRow({ message, onQuote, nativeQuote = false, onForward, continued = false, onDismiss, onRestore, highlighted = false, onMention, senderRole, developerMode = false, avatars, showSenderName = true, memberMenu, reactions, qqFaces = false, onReact, reactionCounts, onRecall }: ChatMessageRowProps) {
  const i18n = useI18n()
  const toast = useToast()
  const out = message.outgoing === true
  const senderName = senderNameOf(message, i18n.locale)
  const timeLabel = new Date(message.timestamp).toLocaleTimeString(i18n.locale, {
    hour: '2-digit',
    minute: '2-digit',
  })
  const pending = message.delivery === 'sending' || message.delivery === 'failed' || message.delivery === 'unknown'
  const draftRef = toDraftReference(message, i18n.locale)
  const quoteReply = nativeQuote && !!draftRef.platformId && !pending
  const showBubbleDiagnostics = developerMode && out && Boolean(message.rendering || message.renderingError || message.messageId)
  const mediaOnly = !pending && !showBubbleDiagnostics && isImageOnlyContent(message.content)
  // QQ: a lone share, music, file or forward card stands on its own instead of inside a coloured bubble.
  const cardOnly = !mediaOnly && !pending && !showBubbleDiagnostics && isStandaloneCardContent(message.content)
  const primaryMessageId = message.messageId || message.platformMessageId || message.id
  const canDiagnose = !out && !message.local
  // QQ: group messages carry the sender's name (and role) above the bubble; own and private ones do not.
  const showMeta = Boolean(message.directionUnknown) || (!continued && !out && (showSenderName || Boolean(senderRole)))

  // 「复制」 copies the whole message as text (line breaks kept, media as placeholders), not the 96-character reference summary.
  const copyText = async () => {
    const text = messageCopyText(message.content, i18n.locale)
    const result = await copyMessageSummary(
      text,
      typeof navigator === 'undefined' ? undefined : navigator.clipboard,
      typeof document === 'undefined' ? undefined : document,
    )
    // Pasting this text into the composer brings the pictures back (message-clipboard-model).
    if (result === 'copied') rememberCopiedMessage(text, messageCopyTextWithoutMedia(message.content, i18n.locale), messageCopyMedia(message.content))
    if (result === 'copied') toast.success(i18n.t("已复制"))
    else if (result === 'unavailable') toast.error(i18n.t("当前浏览器无法访问剪贴板，请选中消息文本手动复制。"))
    else toast.error(i18n.t("复制失败，请选中消息文本手动复制。"))
  }

  const mention = !out && onMention && message.sender?.id
    ? () => onMention({ target: String(message.sender.id), name: senderName })
    : undefined
  // QQ order: copy, reply, forward, @, react; then recall; then the inspection entries.
  const items: ChatMenuItem[] = [
    { key: 'copy', label: i18n.t("复制"), icon: Copy, onSelect: () => { void copyText() } },
    // A native quote-reply where the Host says this kind has one and the row has a platform id; text otherwise (see message-reference-model).
    quoteReply
      ? { key: 'quote', label: i18n.t("引用回复"), title: i18n.t("引用回复：发送时用平台原生的引用回复这条消息"), icon: Quote, onSelect: () => onQuote({ ...draftRef, native: true }) }
      : { key: 'quote', label: i18n.t("引用文本"), title: i18n.t("引用文本：把消息摘要作为文字放进输入框上方，发送时以纯文本发出"), icon: Quote, onSelect: () => onQuote(draftRef) },
    { key: 'forward', label: i18n.t("以文本转发"), title: i18n.t("以文本转发：把消息摘要作为文字放进输入框上方，发送时以纯文本发出，不是原样转发"), icon: Forward, onSelect: () => onForward(draftRef) },
    ...(mention ? [{ key: 'mention', label: i18n.t("提及此人"), icon: AtSign, onSelect: mention }] : []),
    ...(reactions && onReact && !pending ? [{
      key: 'react', label: i18n.t("回应"), icon: SmilePlus,
      dialog: ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => <ReactionPickerDialog open={open} onOpenChange={onOpenChange} options={reactions} qqFaces={qqFaces} onPick={onReact} />,
    }] : []),
    ...(onRecall && !pending ? [{ key: 'recall', label: i18n.t("撤回"), icon: RotateCcw, separated: true, onSelect: onRecall }] : []),
    ...(canDiagnose ? [{
      key: 'diagnose', label: i18n.t("诊断这条入站消息"), icon: Stethoscope, separated: true,
      disabled: !hasConsolePermission('status.view'),
      title: hasConsolePermission('status.view') ? undefined : i18n.t("当前身份无权查看消息诊断"),
      dialog: ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => <MessageDiagnosticsAction message={message} open={open} onOpenChange={onOpenChange} />,
    }] : []),
    ...(developerMode ? [{
      key: 'raw', label: i18n.t("原始数据"), icon: Code, separated: !canDiagnose,
      dialog: ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => <RawMessageDataAction message={message} open={open} onOpenChange={onOpenChange} />,
    }] : []),
  ]

  const avatarName = out ? (avatars?.selfName || senderName) : senderName
  const avatar = (
    <div className="im-message-avatar-col">
      {continued ? (
        <span className="im-message-avatar-spacer" aria-hidden />
      ) : !out && memberMenu?.length ? (
        // Right-clicking a member's picture offers what QQ offers there (@, 禁言, 设管理, 移出).
        <ChatContextMenu items={memberMenu} label={i18n.t("{0} 的操作", [senderName])}>
          {({ Trigger }) => <Trigger asChild><span className="im-message-avatar-trigger"><ChatAvatar name={avatarName} src={avatars?.sender} className="im-message-avatar" /></span></Trigger>}
        </ChatContextMenu>
      ) : (
        <ChatAvatar name={avatarName} src={out ? avatars?.self : avatars?.sender} className="im-message-avatar" />
      )}
    </div>
  )

  return (
    <ChatContextMenu items={items} label={i18n.t("消息操作")}>
      {({ menuButton, Trigger }) => (
        // tabIndex -1: tapping a message on a phone focuses it. The menu region is the bubble column,
        // not the row: the sender's picture has its own (member) menu, and regions must not nest.
        <article
          tabIndex={-1}
          data-row-id={message.id}
          data-message-id={primaryMessageId}
          data-platform-message-id={message.platformMessageId || undefined}
          className={cn(
            'im-message-row',
            out && 'im-message-row--out',
            continued && 'im-message-row--continued',
            highlighted && 'is-jump-highlight im-message-row--highlighted',
          )}
          aria-label={`${senderName} ${timeLabel}`}
          // The menu key / Shift+F10 on the focused row opens the bubble's menu, as a right click there would.
          onContextMenu={(event) => {
            if (event.target !== event.currentTarget) return
            const region = event.currentTarget.querySelector<HTMLElement>('.im-message-main')
            if (!region) return
            event.preventDefault()
            const box = region.getBoundingClientRect()
            region.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 16, clientY: box.top + 16 }))
          }}
        >
          {avatar}
          <Trigger asChild>
          <div className="im-message-main">
            {showMeta ? (
              <div className="im-meta">
                {!out && senderRole === 'owner' ? (
                  <span className="im-meta-role im-meta-role--owner">{i18n.t("群主")}</span>
                ) : null}
                {!out && senderRole === 'admin' ? (
                  <span className="im-meta-role im-meta-role--admin">{i18n.t("管理")}</span>
                ) : null}
                {out ? null : <span className="im-meta-sender">{senderName}</span>}
                {message.directionUnknown && <span className="im-direction-note">{i18n.t("历史方向未记录")}</span>}
              </div>
            ) : null}
            <div
              className={cn(
                'im-bubble',
                out ? 'im-bubble-out' : 'im-bubble-in',
                pending && 'im-bubble--pending',
                mediaOnly && 'im-bubble--media-only',
                cardOnly && 'im-bubble--card-only',
              )}
            >
              <div className="im-message-text break-words">
                <MessageBody content={message.content} />
                {developerMode && out && (
                  <RenderingDiagnostics
                    rendering={message.rendering}
                    messageId={message.messageId}
                    error={message.renderingError}
                  />
                )}
              </div>
            </div>
            {reactionCounts?.length && !pending ? (
              <ReactionChips chips={reactionCounts} options={reactions} qqFaces={qqFaces} onReact={reactions ? onReact : undefined} />
            ) : null}
            {message.local || message.delivery === 'failed' ? <DeliveryStatus message={message} onDismiss={onDismiss} onRestore={onRestore} /> : null}
          </div>
          </Trigger>
          {menuButton}
        </article>
      )}
    </ChatContextMenu>
  )
}
