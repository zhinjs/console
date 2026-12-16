import { StatusState } from '../../components/StatusState'
import { translate } from '../../i18n/locale.mjs'
import { useI18n } from '../../i18n'
import type * as React from 'react'
import type { SetStateAction } from 'react'
import type { ElementType, ReactNode } from 'react'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ComposerAttachmentMenu } from './ComposerAttachmentMenu'
import { ComposerEmojiPicker } from './ComposerEmojiPicker'
import { ComposerMentionPopover } from './ComposerMentionPopover'
import { ComposerVoiceRecorder } from './ComposerVoiceRecorder'
import { ForwardViewerProvider, MediaProxyProvider, MemberNameProvider, ReplyProvider } from './MessageBody'
import { normalizeMediaUrlInput } from './media-source.mjs'
import { resolveMediaSrc } from '@zhin.js/client'
import {
  ArrowLeft,
  AtSign,
  Bell,
  Check,
  Code2,
  Crown,
  FileText,
  Forward,
  Image,
  Loader2,
  MessageSquare,
  Music,
  PanelRightClose,
  PanelRightOpen,
  Quote,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldOff,
  Upload,
  User,
  UserMinus,
  UserPlus,
  Video,
  VolumeX,
  X,
  CheckCheck,
  Copy,
  EyeOff,
  Pin,
  PinOff,
  Settings2,
} from 'lucide-react'
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  cn,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useConfirm,
} from '@zhin.js/console-ui'
import { ConversationSidebar } from './ConversationSidebar'
import { ConversationAiTraceDrawer } from './ConversationAiTraceDrawer'
import { GroupMembersDrawer } from './GroupMembersDrawer'
import { useDeveloperMode } from '../../hooks/useDeveloperMode'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { useIsMobile } from '../../hooks/useIsMobile'
import { scopeHref } from '../../scope/scope-tree.mjs'
import { endpointHref } from '../../console-routes.mjs'
import {
  COMPOSER_NOTICE_COPY,
  chatPane,
  composerAvailability,
  continuationFlags,
} from './chat-workspace-model.mjs'
import { readDraftStore, updateDraftStore, writeDraftStore } from './chat-draft-store.mjs'
import type { ChatRow, ConversationEntry, SidebarSelection } from './types'
import {
  GROUP_PANEL_DRAWER_QUERY,
  memberDrawerAvailable,
  memberDrawerOpen,
  nextMemberDrawerTarget,
  shouldResetMemberDrawer,
} from './group-panel-model.mjs'
import { ChatMessageRow, type MessageDraftReference } from './ChatMessageRow'
import { ChatAvatar } from './ChatAvatar'
import { ChatContextMenu, type ChatMenuItem } from './ChatContextMenu'
import { ConversationSettingsSheet } from './ConversationSettingsSheet'
import { conversationAvatarUrl, knownAvatarIndex, userAvatarUrl, usesQqNumbers } from './chat-avatar-model.mjs'
import { nativeQuoteAvailable, referenceSendOptions } from './message-reference-model.mjs'
import { ChatScrollArea } from './ChatScrollArea'
import { MessageDiagnosticsProvider } from './MessageDiagnostics'
import { canShowReadEmpty } from './endpoint-request.mjs'
import { NoticeReadAction, PendingRequestActions } from './side-event-actions'
import { useEndpointConsole, type EndpointWorkspaceTarget } from './useEndpointConsole'
import { useToast } from '../../components/toast'
import { copyText } from '../clipboard-copy.mjs'
import { copiedMessageFor } from './message-clipboard-model.mjs'
import {
  buildMemberNameMap,
  buildTextAndMentionSegments,
  classifyFileAttachmentType,
  filterMentionCandidates,
  findActiveMentionQuery,
  formatFileSize,
  isAttachmentTooLarge,
  type ComposerMention,
  type MentionCandidate,
} from './rich-segments-model.mjs'
import {
  hasRenderableComposerSegments,
  parseComposerToSegments,
  type MessageContent,
} from '../../utils/parseComposerContent'
import { dayKey, dayLabel } from './date-utils'
import { toRpcChannelParent } from './conversation-labels'
import { CONSOLE_RPC, ENDPOINT_RPC } from '../../contracts/zhin-console'
import { requestConsole } from '../../utils/console-rpc'
import { canRecallMessage, messagePlatformId, reactionOptions, recallFacts } from './message-actions-model.mjs'
import { reactionChips } from './message-reactions-model.mjs'
import { useMessageReactions } from './useMessageReactions'
import { hasConsolePermission } from '../../utils/console-access.mjs'
import type { GroupAction } from './useGroupActions'
import {
  EMPTY_COMPOSER_EXTRAS,
  clearSentComposerExtras,
  conversationSelectionKey,
  isEmptyComposerExtras,
  isImeComposing,
  readComposerDraft,
  shouldSubmitOnEnter,
  writeComposerDraft,
  type ComposerExtras,
} from './composer-draft-model.mjs'

type ComposerMode = 'plain' | 'markdown'

type ComposerAttachment = {
  id: string
  type: 'image' | 'video' | 'audio' | 'file'
  url: string
  name: string
  size?: number
  source: 'local' | 'url'
}

type Extras = ComposerExtras<ComposerAttachment, MessageDraftReference>

function createAttachmentId(type: ComposerAttachment['type']) {
  return `${type}-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function memberRoleOf(member: Record<string, unknown>): string {
  return String(member.role ?? member.permission ?? member.level ?? 'member')
}

function memberRoleLabel(role: string, locale: 'zh-CN' | 'en' = 'zh-CN'): string {
  if (role === 'owner' || role === 'leader') return translate(locale, "群主")
  if (role === 'admin' || role === 'administrator') return translate(locale, "管理")
  return translate(locale, "成员")
}

const DEFAULT_MUTE_MINUTES = 10
/** A pause longer than this between two messages gets its own time line. */
const TIME_SEPARATOR_GAP_MS = 5 * 60 * 1000
const MAX_MUTE_MINUTES = 43200

/** Minutes input rendered inside the mute confirmation; the value is read back through `valueRef`. */
function MuteDurationField({ valueRef }: { valueRef: { current: string } }) {
  const i18n = useI18n()
  const [value, setValue] = useState(valueRef.current)
  return <label className="block space-y-2 text-sm">
    <span className="font-medium">{i18n.t("禁言时长（分钟）")}</span>
    <Input type="number" min={1} max={MAX_MUTE_MINUTES} inputMode="numeric" value={value}
      onChange={(event) => { setValue(event.target.value); valueRef.current = event.target.value }} />
    <small className="text-muted-foreground">{i18n.t("1 分钟到 30 天（43200 分钟）。")}</small>
  </label>
}

export type ChatWorkspaceMode = 'account' | 'conversation'

export interface EndpointWorkspaceProps {
  readonly target?: EndpointWorkspaceTarget
  /**
   * `account`: the account's 聊天 tab — the conversation list beside the chat; the URL decides the
   * selected conversation (`target` follows it) and every pick is reported through
   * `onSelectionChange`. `conversation`: one conversation's own chat, no list.
   */
  readonly mode?: ChatWorkspaceMode
  readonly onSelectionChange?: (selection: SidebarSelection | null) => void
  /** Phone only: back from the chat pane to the list pane. */
  readonly onBack?: () => void
  /** Optional quick-start handler shown when the account is offline in the composer notice. */
  readonly onStartAccount?: () => void
  readonly startingAccount?: boolean
}

/**
 * The chat of an object page's 聊天 tab. The account workspace stays mounted while the URL moves
 * between its conversations (drafts, scroll and history caches stay); a conversation page mounts
 * one per conversation.
 */
export function EndpointWorkspaceView({ target, mode = 'account', onSelectionChange, onBack, onStartAccount, startingAccount }: EndpointWorkspaceProps & { target: EndpointWorkspaceTarget }) {
  const key = mode === 'conversation'
    ? `${target.adapter}\u0000${target.endpointId}\u0000${target.channelType ?? ''}\u0000${target.channelId ?? ''}`
    : `${target.adapter}\u0000${target.endpointId}`
  return <EndpointWorkspace key={key} target={target} mode={mode} onSelectionChange={onSelectionChange} onBack={onBack} onStartAccount={onStartAccount} startingAccount={startingAccount} />
}

function EndpointWorkspace({ target, mode = 'account', onSelectionChange, onBack, onStartAccount, startingAccount }: EndpointWorkspaceProps = {}) {
  const i18n = useI18n()
  const toast = useToast()
  const ctx = useEndpointConsole(target)
  // Sending names the account (adapter + endpointKey), so an account- or adapter-scoped binding counts.
  const readOnly = !hasConsolePermission('endpoint.operate', undefined, target?.adapter && target.endpointId
    ? { kind: 'endpoint', adapter: target.adapter, endpoint: target.endpointId } : undefined)

  if (!ctx.valid) {
    return (
      <div className="p-4">
        <Alert>
          <AlertDescription>{i18n.t("参数无效")}</AlertDescription>
        </Alert>
      </div>
    )
  }

  const {
    adapter,
    endpointId,
    info,
    loadErr,
    reloadInfo,
    groupRoster,
    msgContent,
    setMsgContent,
    sending,
    listLoading,
    listNotice,
    selection,
    setSelection,
    channels,
    listSearch,
    setListSearch,
    conversationSections,
    sectionCollapsed,
    systemSectionCollapsed,
    toggleSection,
    toggleSystemSection,
    members,
    membersLoading,
    membersGroupKey,
    membersFailed,
    channelMessages,
    inboxMessagesLoading,
    inboxMessagesError,
    inboxMessagesHasMore,
    inboxMessagesEnabled,
    loadInboxMessages,
    inboxMessages,
    requestList,
    requestsLoading,
    requestsError,
    requestsAvailable,
    noticeList,
    noticesLoading,
    noticesError,
    noticesAvailable,
    inboxRequestsError,
    inboxNoticesError,
    requestsTab,
    setRequestsTab,
    noticesTab,
    setNoticesTab,
    inboxRequests,
    inboxRequestsLoading,
    inboxRequestsHasMore,
    inboxRequestsEnabled,
    loadInboxRequests,
    inboxNotices,
    inboxNoticesLoading,
    inboxNoticesHasMore,
    inboxNoticesEnabled,
    loadInboxNotices,
    deleteFriend,
    togglePinnedConversation,
    removeConversationFromList,
    markEntryRead,
    handleSend,
    dismissLocal,
    restoreLocal,
    hasTextDrafts,
    draftStoreKey,
    forgetRequest,
    forgetNotice,
    reloadPendingRequests,
    reloadUnreadNotices,
    loadMembers,
    groupAction,
    loadLists,
    loadRequestsFromServer,
    refreshNotices,
    getChannelIcon,
    showRightPanel,
    capabilities,
  } = ctx

  const [composerMode, setComposerMode] = useState<ComposerMode>('plain')
  const { reactionsFor, applyReaction } = useMessageReactions({ adapter, endpointId, selection, inboxMessages })
  // Attachments, quote/forward and the half-typed media URL are kept per conversation, like the
  // message text: another chat never shows (or sends) this chat's draft.
  const draftKey = conversationSelectionKey(selection)
  // Kept in memory per account (chat-draft-store) so leaving the tab does not lose them.
  const [extrasDrafts, setExtrasDrafts] = useState<Record<string, Extras>>(() => (draftStoreKey ? readDraftStore<Record<string, Extras>>(draftStoreKey, 'extras') : undefined) ?? {})
  const composerExtras = readComposerDraft<Extras>(extrasDrafts, draftKey, EMPTY_COMPOSER_EXTRAS)
  const updateComposerExtras = <K extends keyof Extras>(field: K, next: SetStateAction<Extras[K]>) => {
    setExtrasDrafts((prev) => {
      const current = readComposerDraft<Extras>(prev, draftKey, EMPTY_COMPOSER_EXTRAS)
      const value = typeof next === 'function' ? (next as (previous: Extras[K]) => Extras[K])(current[field]) : next
      return writeComposerDraft<Extras>(prev, draftKey, { ...current, [field]: value }, isEmptyComposerExtras)
    })
  }
  const { mediaPanel, mediaUrl, attachments: composerAttachments, quote: quoteDraft, forward: forwardDraft } = composerExtras
  const setMediaPanel = (next: SetStateAction<Extras['mediaPanel']>) => updateComposerExtras('mediaPanel', next)
  const setMediaUrl = (next: SetStateAction<string>) => updateComposerExtras('mediaUrl', next)
  const setComposerAttachments = (next: SetStateAction<readonly ComposerAttachment[]>) => updateComposerExtras('attachments', next)
  const setQuoteDraft = (next: SetStateAction<MessageDraftReference | null>) => updateComposerExtras('quote', next)
  const setForwardDraft = (next: SetStateAction<MessageDraftReference | null>) => updateComposerExtras('forward', next)
  const [developerMode] = useDeveloperMode()
  const [aiTraceOpen, setAiTraceOpen] = useState(false)
  const [memberSearch, setMemberSearch] = useState('')
  const [rightPanelExpanded, setRightPanelExpanded] = useState(true)
  const [dragActive, setDragActive] = useState(false)
  const dragDepthRef = useRef(0)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  // Below 900px the member column is hidden (im-workspace.css); the header offers it as a drawer.
  const narrowWorkspace = useMediaQuery(GROUP_PANEL_DRAWER_QUERY)
  const [memberDrawerFor, setMemberDrawerFor] = useState<string | null>(null)
  const showMemberDrawer = memberDrawerAvailable({ showRightPanel, narrow: narrowWorkspace })
  const memberDrawerIsOpen = memberDrawerOpen(memberDrawerFor, membersGroupKey, showMemberDrawer)
  // Switching conversation or widening the window closes the drawer (adjust-state-during-render).
  if (shouldResetMemberDrawer(memberDrawerFor, membersGroupKey, showMemberDrawer)) setMemberDrawerFor(null)
  const setMemberDrawerIsOpen = (open: boolean) => setMemberDrawerFor(nextMemberDrawerTarget(open, membersGroupKey))
  const { confirm, ConfirmDialog: ConfirmDialogHost } = useConfirm()
  const muteMinutesRef = useRef(String(DEFAULT_MUTE_MINUTES))
  const imageFileRef = useRef<HTMLInputElement>(null)
  const videoFileRef = useRef<HTMLInputElement>(null)
  const audioFileRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const messageStackRef = useRef<HTMLDivElement>(null)
  const [highlightedRowId, setHighlightedRowId] = useState<string | null>(null)
  const highlightTimerRef = useRef<number | null>(null)
  const [mentionsDrafts, setMentionsDrafts] = useState<Record<string, readonly ComposerMention[]>>({})
  const pendingMentions = readComposerDraft<readonly ComposerMention[]>(mentionsDrafts, draftKey, [])
  const [mentionTrigger, setMentionTrigger] = useState<{ start: number; end: number; query: string } | null>(null)
  const [mentionActiveIndex, setMentionActiveIndex] = useState(0)

  useEffect(() => {
    setMentionTrigger(null)
    setMentionActiveIndex(0)
    setAiTraceOpen(false)
  }, [draftKey])

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current != null) window.clearTimeout(highlightTimerRef.current)
    }
  }, [])

  /** Deletes the open private chat's friend, or `target` (a row's right-click menu), after confirming. */
  const handleDeleteFriend = async (target?: { id: string; name: string }) => {
    const open = selection?.type === 'channel' && selection.channelType === 'private' ? selection : null
    const friend = target ?? open
    if (!friend) return
    const ok = await confirm({
      title: i18n.t("删除好友"),
      description: i18n.t("确定删除好友「{0}」？此操作不可撤销。", [friend.name]),
      confirmLabel: i18n.t("删除"),
      variant: 'destructive',
    })
    if (ok && await deleteFriend(target) && open?.id === friend.id) onSelectionChange?.(null)
  }

  /** Every pick in the list goes to the URL too, so refresh and back restore it. */
  const select = (next: SidebarSelection | null) => {
    setSelection(next)
    onSelectionChange?.(next)
  }
  const selectEntry = (entry: ConversationEntry) => select({
    type: 'channel',
    id: entry.id,
    name: entry.name,
    channelType: entry.channelType,
    ...(entry.parent ? { parent: entry.parent } : {}),
  })

  // The conversation settings sheet also opens from a row's 「会话设置」 (after selecting that row).
  // Keyed by conversation, so a sheet left open never pops up again on another conversation.
  const [settingsFor, setSettingsFor] = useState<string | null>(null)
  // Messages this Console recalled (platform ids): shown as QQ's 「你撤回了一条消息」 line until reload.
  const [recalledIds, setRecalledIds] = useState<ReadonlySet<string>>(() => new Set())
  /** QQ-style right-click (long-press) menu of a conversation row. */
  const conversationMenu = (entry: ConversationEntry): ChatMenuItem[] => {
    const group = entry.channelType === 'group'
    return [
      { key: 'pin', label: entry.pinned ? i18n.t('取消置顶') : i18n.t('置顶'), icon: entry.pinned ? PinOff : Pin, onSelect: () => togglePinnedConversation(entry) },
      ...(entry.unreadCount > 0 ? [{ key: 'read', label: i18n.t('标为已读'), icon: CheckCheck, onSelect: () => markEntryRead(entry) }] : []),
      { key: 'settings', label: group ? i18n.t('群聊设置') : entry.channelType === 'private' ? i18n.t('聊天设置') : i18n.t('频道设置'), icon: Settings2, onSelect: () => { selectEntry(entry); setSettingsFor(`${entry.channelType}:${entry.id}`) } },
      { key: 'copy-id', label: i18n.t('复制会话 ID'), icon: Copy, onSelect: () => {
        void copyText(entry.id, navigator.clipboard, document).then(ok => ok ? toast.success(i18n.t('已复制')) : toast.error(i18n.t('复制失败')))
      } },
      { key: 'remove', label: i18n.t('从列表中移除'), title: i18n.t('只在这个浏览器里隐藏；有新消息或搜索时会再出现。'), icon: EyeOff, separated: true, onSelect: () => {
        removeConversationFromList(entry)
        // Removing the open conversation closes it, like QQ; otherwise it would stay listed while open.
        if (selection?.type === 'channel' && selection.channelType === entry.channelType && selection.id === entry.id) select(null)
      } },
      ...(!readOnly && entry.channelType === 'private' && capabilities.deleteFriend
        ? [{ key: 'delete-friend', label: i18n.t('删除好友'), icon: UserMinus, danger: true, onSelect: () => { void handleDeleteFriend({ id: entry.id, name: entry.name }) } }]
        : []),
    ]
  }

  const isMobile = useIsMobile()
  const pane = chatPane(mode, selection)
  useEffect(() => { if (draftStoreKey) writeDraftStore(draftStoreKey, 'extras', extrasDrafts) }, [draftStoreKey, extrasDrafts])
  // Unsent text or attachments: ask before a refresh or closing the window drops them.
  const unsent = hasTextDrafts || Object.keys(extrasDrafts).length > 0
  useEffect(() => {
    if (!unsent) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsent])

  const handleGroupAction = async (
    type: GroupAction,
    userId: number | string,
    memberName: string,
    extra?: { enable?: boolean },
  ) => {
    // The member was picked from this group's list; the action is refused if the group changes meanwhile.
    const targetGroupKey = membersGroupKey
    muteMinutesRef.current = String(DEFAULT_MUTE_MINUTES)
    const revoke = type === ENDPOINT_RPC.GROUP_ADMIN && extra?.enable === false
    const prompts: Record<typeof type, { title: string; description: string; confirmLabel: string; destructive?: boolean; children?: ReactNode }> = {
      [ENDPOINT_RPC.GROUP_KICK]: {
        title: i18n.t("踢出群成员"),
        description: i18n.t("确定将「{0}」踢出群聊？", [memberName]),
        confirmLabel: i18n.t("踢出"),
        destructive: true,
      },
      [ENDPOINT_RPC.GROUP_MUTE]: {
        title: i18n.t("禁言成员"),
        description: i18n.t("确定禁言「{0}」？", [memberName]),
        confirmLabel: i18n.t("禁言"),
        children: <MuteDurationField valueRef={muteMinutesRef} />,
      },
      [ENDPOINT_RPC.GROUP_ADMIN]: {
        title: revoke ? i18n.t("取消管理员") : i18n.t("设为管理员"),
        description: revoke ? i18n.t("确定取消「{0}」的群管理员身份？", [memberName]) : i18n.t("确定将「{0}」设为群管理员？", [memberName]),
        confirmLabel: revoke ? i18n.t("取消管理员") : i18n.t("设为管理员"),
      },
    }
    const prompt = prompts[type]
    const ok = await confirm({
      title: prompt.title,
      description: prompt.description,
      children: prompt.children,
      confirmLabel: prompt.confirmLabel,
      variant: prompt.destructive ? 'destructive' : 'default',
    })
    if (!ok) return
    if (type === ENDPOINT_RPC.GROUP_MUTE) {
      const minutes = Math.min(MAX_MUTE_MINUTES, Math.max(1, Math.round(Number(muteMinutesRef.current)) || DEFAULT_MUTE_MINUTES))
      await groupAction(type, userId, { ...extra, duration: minutes * 60 }, targetGroupKey)
      return
    }
    await groupAction(type, userId, extra, targetGroupKey)
  }

  /** QQ's member menu (right click on a member or on a sender's picture): @, then moderation; the owner cannot be moderated. */
  const memberMenuItems = (uid: string, name: string, roleKind: 'owner' | 'admin' | 'member' | 'unknown'): ChatMenuItem[] => {
    if (readOnly) return []
    const items: ChatMenuItem[] = [
      { key: 'mention', label: i18n.t("提及此人"), icon: AtSign, onSelect: () => { insertMention({ target: uid, name }); setMemberDrawerIsOpen(false) } },
    ]
    // The owner cannot be moderated; an unknown role (members not loaded yet) offers nothing that depends on it.
    if (roleKind === 'owner' || roleKind === 'unknown') return items
    if (capabilities.muteGroupMember) items.push({ key: 'mute', label: i18n.t("禁言"), icon: VolumeX, separated: true, onSelect: () => void handleGroupAction(ENDPOINT_RPC.GROUP_MUTE, uid, name) })
    if (capabilities.setGroupAdmin) items.push({
      key: 'admin', label: roleKind === 'admin' ? i18n.t("取消管理") : i18n.t("设为管理"), icon: roleKind === 'admin' ? ShieldOff : Shield,
      separated: !capabilities.muteGroupMember,
      onSelect: () => void handleGroupAction(ENDPOINT_RPC.GROUP_ADMIN, uid, name, { enable: roleKind !== 'admin' }),
    })
    if (capabilities.kickGroupMember) items.push({ key: 'kick', label: i18n.t("踢出群成员"), icon: UserMinus, danger: true, separated: true, onSelect: () => void handleGroupAction(ENDPOINT_RPC.GROUP_KICK, uid, name) })
    return items
  }

  const insertAtCursor = (token: string) => {
    const el = textareaRef.current
    if (!el) {
      setMsgContent((c) => c + token)
      return
    }
    const start = el.selectionStart ?? msgContent.length
    const end = el.selectionEnd ?? start
    const next = msgContent.slice(0, start) + token + msgContent.slice(end)
    setMsgContent(next)
    const nextPos = start + token.length
    window.requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(nextPos, nextPos)
    })
  }

  const insertMention = (mention: ComposerMention, replaceRange?: { start: number; end: number }) => {
    const cleanTarget = mention.target.trim()
    const cleanName = mention.name.trim()
    if (!cleanTarget || !cleanName) return
    setMentionsDrafts((prev) => {
      const current = readComposerDraft<readonly ComposerMention[]>(prev, draftKey, [])
      const next = [...current.filter((m) => m.name !== cleanName), { target: cleanTarget, name: cleanName }]
      return writeComposerDraft<readonly ComposerMention[]>(prev, draftKey, next, (list) => list.length === 0)
    })
    const token = `@${cleanName} `
    const el = textareaRef.current
    if (replaceRange) {
      const nextText = msgContent.slice(0, replaceRange.start) + token + msgContent.slice(replaceRange.end)
      setMsgContent(nextText)
      const nextPos = replaceRange.start + token.length
      setMentionTrigger(null)
      setMentionActiveIndex(0)
      if (el) {
        window.requestAnimationFrame(() => {
          el.focus()
          el.setSelectionRange(nextPos, nextPos)
        })
      }
      return
    }
    setMentionTrigger(null)
    setMentionActiveIndex(0)
    insertAtCursor(token)
  }

  const updateMentionTrigger = (text: string, cursorPos: number | null) => {
    if (composerMode === 'markdown' || selection?.type !== 'channel' || selection.channelType === 'private') {
      setMentionTrigger(null)
      return
    }
    const trigger = findActiveMentionQuery(text, cursorPos ?? text.length)
    setMentionTrigger(trigger)
    setMentionActiveIndex(0)
  }

  const handleJumpToMessage = (targetMessageId: string) => {
    const matched = channelMessages.find(
      (m) => m.id === targetMessageId || m.messageId === targetMessageId || m.platformMessageId === targetMessageId,
    )
    const container = messageStackRef.current
    let targetEl: HTMLElement | null = null
    if (container) {
      const rows = container.querySelectorAll<HTMLElement>('[data-row-id], [data-message-id], [data-platform-message-id]')
      for (const row of rows) {
        if (
          (matched && row.dataset.rowId === matched.id) ||
          row.dataset.messageId === targetMessageId ||
          row.dataset.platformMessageId === targetMessageId ||
          row.dataset.rowId === targetMessageId
        ) {
          targetEl = row
          break
        }
      }
    }
    if (!targetEl) {
      toast.info(i18n.t("未在当前已加载的消息中找到该引用消息"))
      return
    }
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setHighlightedRowId(matched?.id ?? targetMessageId)
    if (highlightTimerRef.current != null) window.clearTimeout(highlightTimerRef.current)
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedRowId(null)
      highlightTimerRef.current = null
    }, 1600)
  }

  const readFileAsAttachment = (file: File, kind?: ComposerAttachment['type']) => {
    if (isAttachmentTooLarge(file)) {
      toast.error(i18n.t("附件大小不能超过 25 MB"))
      return
    }
    const resolvedType: ComposerAttachment['type'] = kind ?? classifyFileAttachmentType(file)
    const fallbackName =
      resolvedType === 'image'
        ? i18n.t("本地图片")
        : resolvedType === 'video'
          ? i18n.t("本地视频")
          : resolvedType === 'audio'
            ? i18n.t("本地音频")
            : i18n.t("本地文件")
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result || '')
      if (!dataUrl) return
      setComposerAttachments((prev) => [
        ...prev,
        {
          id: createAttachmentId(resolvedType),
          type: resolvedType,
          url: dataUrl,
          name: file.name || fallbackName,
          size: file.size,
          source: 'local',
        },
      ])
    }
    reader.readAsDataURL(file)
  }

  const commitMediaUrl = () => {
    if (!mediaPanel) return
    const normalized = normalizeMediaUrlInput(mediaUrl, mediaPanel)
    if (!normalized) return
    setComposerAttachments((prev) => [
      ...prev,
      {
        id: createAttachmentId(mediaPanel),
        type: mediaPanel,
        url: normalized,
        name: mediaPanel === 'image' ? i18n.t("图片链接") : mediaPanel === 'video' ? i18n.t("视频链接") : i18n.t("音频链接"),
        source: 'url',
      },
    ])
    setMediaUrl('')
    setMediaPanel(null)
  }

  const onPickImageFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f?.type.startsWith('image/')) return
    readFileAsAttachment(f, 'image')
  }

  const onPickVideoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    readFileAsAttachment(f, 'video')
  }

  const onPickAudioFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    readFileAsAttachment(f, 'audio')
  }

  const onPickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    readFileAsAttachment(f)
  }

  const onPasteComposer = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    // A message copied from this chat with pictures: its text plus the pictures as attachments.
    const copied = copiedMessageFor(e.clipboardData?.getData('text/plain') ?? '')
    if (copied) {
      e.preventDefault()
      if (copied.plainText) insertAtCursor(copied.plainText)
      setComposerAttachments((prev) => [
        ...prev,
        ...copied.media.map((item) => ({
          id: createAttachmentId(item.type),
          type: item.type,
          url: item.url,
          name: item.type === 'image' ? i18n.t("图片") : item.type === 'video' ? i18n.t("视频") : i18n.t("语音"),
          source: item.url.startsWith('data:') ? 'local' as const : 'url' as const,
        })),
      ])
      return
    }
    const items = Array.from(e.clipboardData?.items ?? [])
    const imageFiles: File[] = []
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile()
        if (file) imageFiles.push(file)
      }
    }
    if (!imageFiles.length) return
    e.preventDefault()
    for (const file of imageFiles) {
      readFileAsAttachment(file, 'image')
    }
  }

  const onComposerDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!Array.from(e.dataTransfer?.types ?? []).includes('Files')) return
    e.preventDefault()
    dragDepthRef.current += 1
    setDragActive(true)
  }

  const onComposerDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!Array.from(e.dataTransfer?.types ?? []).includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }

  const onComposerDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!Array.from(e.dataTransfer?.types ?? []).includes('Files')) return
    e.preventDefault()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setDragActive(false)
  }

  const onComposerDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const files = Array.from(e.dataTransfer?.files ?? [])
    dragDepthRef.current = 0
    setDragActive(false)
    if (!files.length) return
    e.preventDefault()
    for (const file of files) {
      readFileAsAttachment(file)
    }
  }

  const removeAttachment = (id: string) => {
    setComposerAttachments((prev) => prev.filter((item) => item.id !== id))
  }

  const clearMessageDrafts = () => {
    setQuoteDraft(null)
    setForwardDraft(null)
  }

  const buildComposerSegments = (): MessageContent => {
    const parsedPlain =
      composerMode === 'plain'
        ? buildTextAndMentionSegments(msgContent, pendingMentions, parseComposerToSegments)
        : []
    const baseSegments: MessageContent =
      composerMode === 'markdown'
        ? msgContent.trim()
          ? [{ type: 'markdown', data: { text: msgContent } }]
          : []
        : hasRenderableComposerSegments(parsedPlain)
          ? parsedPlain
          : []

    const attachmentSegments: MessageContent = composerAttachments.map((item) => ({
      type: item.type,
      data: {
        url: item.url,
        name: item.name,
        ...(item.size != null ? { size: item.size } : {}),
        source: item.source,
      },
    }))

    return [...baseSegments, ...attachmentSegments]
  }

  const nativeQuote = nativeQuoteAvailable(info?.kinds, selection?.type === 'channel' ? selection.channelType : undefined)
  const openKind = selection?.type === 'channel' ? selection.channelType : undefined
  // The account's group list was read and no longer has the open group: history only. A group with a
  // message newer than that read was joined since (the list is not re-read on joins), so it stays open.
  const leftGroup = selection?.type === 'channel' && selection.channelType === 'group' && info?.connected === true
    && groupRoster != null && !groupRoster.ids.has(selection.id)
    && channelMessages.every((message) => message.timestamp < groupRoster.at)
  const recallKind = readOnly || leftGroup ? null : recallFacts(info?.kinds, openKind)
  const reactionKind = readOnly || leftGroup ? null : reactionOptions(info?.kinds, openKind)

  /** The conversation address of `endpoint.recall_message` / `endpoint.react_message` (as a send names it). */
  const messageAddress = () => selection?.type === 'channel'
    ? {
        adapter, endpointKey: endpointId, channelType: selection.channelType, channelId: selection.id,
        ...(selection.parent ? { parent: toRpcChannelParent(selection.parent) } : {}),
      }
    : null

  const recallMessage = async (message: ChatRow, own: boolean, senderName: string) => {
    const address = messageAddress()
    const messageId = messagePlatformId(message)
    if (!address || !messageId) return
    // Recalling someone else's message is a moderation step: confirm it, as QQ asks for 撤回 on others.
    if (!own) {
      const ok = await confirm({
        title: i18n.t('撤回消息'),
        description: i18n.t('确定撤回「{0}」的这条消息？', [senderName]),
        confirmLabel: i18n.t('撤回'),
        variant: 'destructive',
      })
      if (!ok) return
    }
    try {
      await requestConsole({ type: CONSOLE_RPC.MESSAGE_RECALL, ...address, messageId })
      setRecalledIds(previous => new Set(previous).add(messageId))
    } catch (error) {
      toast.error((error as Error).message, i18n.t('撤回失败'))
    }
  }

  const reactToMessage = async (message: ChatRow, emoji: string) => {
    const address = messageAddress()
    const messageId = messagePlatformId(message)
    if (!address || !messageId) return
    try {
      await requestConsole({ type: CONSOLE_RPC.MESSAGE_REACT, ...address, messageId, emoji })
      // Shown at once; the Host records it under the account's endpoint key, so its push changes nothing.
      applyReaction(messageId, { reaction: emoji, operation: 'added', actor: { id: String(endpointId) } })
      toast.success(i18n.t('已回应'))
    } catch (error) {
      toast.error((error as Error).message, i18n.t('回应失败'))
    }
  }

  const handleSendWithDrafts = () => {
    const overrideSegments = buildComposerSegments()
    const { textPrefix, displayPrefixSegments, replyTo } = referenceSendOptions({ quote: quoteDraft, forward: forwardDraft }, nativeQuote, i18n.t)

    const sentExtras = composerExtras
    const sentStoreKey = draftStoreKey
    void handleSend({
      overrideSegments,
      displayPrefixSegments,
      textPrefix,
      replyTo,
      // Clear what was sent from the conversation it was sent to, even if the user switched away
      // (or left the tab: the store is cleared as well, so nothing is offered for a second send).
      onSent: ({ draftKey: sentKey }) => {
        const clear = (prev: Record<string, Extras>) => writeComposerDraft<Extras>(prev, sentKey,
          clearSentComposerExtras(readComposerDraft<Extras>(prev, sentKey, EMPTY_COMPOSER_EXTRAS), sentExtras), isEmptyComposerExtras)
        if (sentStoreKey) updateDraftStore<Record<string, Extras>>(sentStoreKey, 'extras', clear)
        setExtrasDrafts(clear)
        setMentionsDrafts((prev) => writeComposerDraft<readonly ComposerMention[]>(prev, sentKey, [], (list) => list.length === 0))
        setMentionTrigger(null)
      },
    })
  }

  const composerSegments = buildComposerSegments()
  // A native quote-reply carries no text of its own: it needs a message to quote with.
  const nativeQuoteDraft = quoteDraft?.native === true && nativeQuote && !!quoteDraft.platformId
  const canSend =
    !readOnly &&
    !sending &&
    (hasRenderableComposerSegments(composerSegments) || (quoteDraft != null && !nativeQuoteDraft) || forwardDraft != null)

  const normalizedMembers = members.map((m, i) => {
    const record = m as Record<string, unknown>
    const uid = String(m.user_id ?? record.id ?? i)
    const name = String(m.nickname ?? record.name ?? record.card ?? uid)
    const role = memberRoleOf(record)
    return { raw: m, uid, name, role, index: i }
  })
  const avatarByUid = useMemo(() => knownAvatarIndex(members, channelMessages), [members, channelMessages])
  const mentionCandidates: MentionCandidate[] =
    mentionTrigger && selection?.type === 'channel' && selection.channelType !== 'private'
      ? filterMentionCandidates(normalizedMembers, mentionTrigger.query, {
          includeAll: true,
          allLabel: i18n.t("全体成员"),
        })
      : []
  const safeMentionIndex = mentionCandidates.length > 0 ? Math.min(mentionActiveIndex, mentionCandidates.length - 1) : 0
  const roleFilterValue = (raw: string): 'owner' | 'admin' | 'member' => {
    const role = raw.trim().toLowerCase()
    if (role === 'owner' || role === 'leader') return 'owner'
    if (role === 'admin' || role === 'administrator') return 'admin'
    return 'member'
  }
  // Like QQ: one list, 群主 first, then 管理员, then members (no role tabs or counts per role).
  const ROLE_RANK = { owner: 0, admin: 1, member: 2 } as const
  const memberQuery = memberSearch.trim().toLowerCase()
  const filteredMembers = normalizedMembers
    .filter((m) => !memberQuery || `${m.uid} ${m.name} ${m.role}`.toLowerCase().includes(memberQuery))
    .map((member, index) => ({ member, index, rank: ROLE_RANK[roleFilterValue(member.role)] }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ member }) => member)
  const memberCounts = { total: normalizedMembers.length }

  /** Member list and moderation, shown as the right column on wide screens and in a drawer below 900px. */
  const renderMemberPanel = (Title: ElementType, Description: ElementType) => (
    <>
      <div className="im-right-header p-3 border-b border-border/60">
        <div className="im-member-panel-title items-center">
          <div className="min-w-0 flex items-center gap-2">
            <Title className="text-sm font-semibold">{i18n.t("群成员")}</Title>
            <Description className="sr-only">{i18n.t("群成员")}</Description>
            <Badge variant="secondary" className="im-member-total">
              {memberCounts.total}
            </Badge>
          </div>
          <Button
            size="icon"
            variant="ghost"
            className="im-header-icon-button h-7 w-7 shrink-0"
            onClick={() => void loadMembers()}
            disabled={membersLoading}
            aria-label={i18n.t("刷新成员列表")}
            title={i18n.t("刷新成员列表")}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', membersLoading && 'animate-spin')} aria-hidden />
          </Button>
        </div>
      </div>
      <div className="im-right-actions p-2 border-b border-border/60">
        <div className="im-member-search">
          <Search className="h-3.5 w-3.5" />
          <Input
            value={memberSearch}
            onChange={(e) => setMemberSearch(e.target.value)}
            aria-label={i18n.t("搜索成员")}
            placeholder={i18n.t("搜索成员昵称、ID 或角色")}
            className="h-8 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0"
          />
        </div>
      </div>
      <div className="im-member-list flex-1 overflow-y-auto p-2 space-y-1 min-h-0">
        {filteredMembers.length === 0 && (
          <div className="im-member-empty">
            <User className="h-8 w-8 opacity-30" />
            <span>{membersLoading ? i18n.t("正在加载成员") : membersFailed ? i18n.t("成员加载失败，请点击「加载成员」重试") : i18n.t("暂无匹配成员")}</span>
            {members.length === 0 ? (
              <Button
                size="sm"
                variant="secondary"
                className="im-secondary-action mt-2"
                onClick={() => void loadMembers()}
                disabled={membersLoading}
              >
                {membersLoading ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
                {i18n.t("加载成员")}
              </Button>
            ) : null}
          </div>
        )}
        {filteredMembers.map((item) => {
          const uid = item.uid
          const roleKind = roleFilterValue(item.role)
          return (
            <ChatContextMenu key={`${uid}-${item.index}`} items={memberMenuItems(uid, item.name, roleKind)} label={i18n.t("{0} 的操作", [item.name])}>
              {({ menuButton, Trigger }) => (
                <div className="im-member-card-wrap">
                <Trigger asChild>
                <div
                  tabIndex={-1}
                  className={cn('im-member-card text-xs', `im-member-card--${roleKind}`)}
                  onDoubleClick={readOnly ? undefined : () => { insertMention({ target: uid, name: item.name }); setMemberDrawerIsOpen(false) }}
                >
                  <div className="im-member-card-main">
                    <ChatAvatar name={item.name} src={userAvatarUrl(adapter, uid, avatarByUid.get(uid))} className="im-member-avatar" />
                    <span className="im-member-identity">
                      <span className="im-member-name-row">
                        <span className="im-member-name" title={item.name}>{item.name}</span>
                        {roleKind !== 'member' ? (
                          <span className={cn('im-meta-role', roleKind === 'owner' ? 'im-meta-role--owner' : 'im-meta-role--admin')} title={memberRoleLabel(item.role, i18n.locale)}>
                            {roleKind === 'owner' ? <Crown className="h-3 w-3" aria-hidden /> : <Shield className="h-3 w-3" aria-hidden />}
                            {memberRoleLabel(item.role, i18n.locale)}
                          </span>
                        ) : null}
                      </span>
                      <span className="im-member-id" title={uid}>{uid}</span>
                    </span>
                  </div>
                </div>
                </Trigger>
                {menuButton}
                </div>
              )}
            </ChatContextMenu>
          )
        })}
      </div>
    </>
  )

  const selfName = info?.nickname || endpointId || i18n.t("我")
  const selfAvatar = userAvatarUrl(adapter, endpointId, info?.avatarUrl)

  // One role source for the member list, the badges above bubbles and the sender-picture menu.
  const memberRoleByUid = new Map(normalizedMembers.map((member) => [String(member.uid), roleFilterValue(member.role)] as const))

  const memberNameMap = useMemo(() => buildMemberNameMap(members, channelMessages), [members, channelMessages])

  let lastDay = ''
  const continued = continuationFlags(channelMessages)
  const availability = composerAvailability({ canOperate: !readOnly, connected: info?.connected, leftGroup })
  const selectedEntry = selection?.type === 'channel'
    ? channels.find((entry) => entry.channelType === selection.channelType && entry.id === selection.id)
    : undefined
  const selectedName = selection?.type === 'channel' ? selectedEntry?.name ?? selection.name : ''
  // A private chat with no listed picture shows the peer's picture from their messages.
  const selectedAvatar = selection?.type === 'channel'
    ? conversationAvatarUrl(adapter, selection.channelType, selection.id,
      selectedEntry?.avatar ?? (selection.channelType === 'private' ? avatarByUid.get(selection.id) : undefined))
    : null

  return (
    <MessageDiagnosticsProvider>
    <div className={cn('sandbox-container im-layout', `im-layout--${mode}`, `is-${pane}-pane`)}>
      {mode === 'account' ? (
        <ConversationSidebar
          adapter={adapter}
          endpointId={endpointId}
          backHref={endpointHref(adapter, endpointId)}
          loadErr={loadErr}
          onRetryInfo={() => void reloadInfo()}
          listLoading={listLoading}
          listNotice={listNotice}
          listSearch={listSearch}
          onListSearchChange={setListSearch}
          conversationSections={conversationSections}
          sectionCollapsed={sectionCollapsed}
          systemSectionCollapsed={systemSectionCollapsed}
          onToggleSection={toggleSection}
          onToggleSystemSection={toggleSystemSection}
          selection={selection}
          onSelectChannel={selectEntry}
          conversationMenu={conversationMenu}
          onSelectRequests={() => select({ type: 'requests' })}
          onSelectNotices={() => select({ type: 'notices' })}
          requestCount={requestList.length}
          noticeCount={noticeList.length}
          onRefresh={() => void loadLists()}
        />
      ) : null}

      <div className="im-main-split">
        <div className="im-center">
          {selection?.type === 'channel' && (
            <>
              <header className="im-chat-header im-chat-header--channel">
                {mode === 'account' && onBack ? (
                  <Button variant="ghost" size="icon" className="im-chat-back im-header-icon-button h-9 w-9" onClick={onBack} aria-label={i18n.t("返回会话列表")} title={i18n.t("返回会话列表")}>
                    <ArrowLeft className="h-4 w-4" />
                  </Button>
                ) : mode === 'conversation' ? (
                  <Button variant="ghost" size="icon" className="im-header-icon-button h-8 w-8 shrink-0" asChild>
                    <Link
                      to={scopeHref({ adapter, endpoint: endpointId, kind: selection.channelType, id: selection.id })}
                      aria-label={i18n.t("返回会话概览")}
                      title={i18n.t("返回会话概览")}
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </Link>
                  </Button>
                ) : null}
                {selection.channelType === 'channel' ? (
                  <div className="im-chat-avatar shrink-0" aria-hidden>
                    {getChannelIcon(selection.channelType)}
                  </div>
                ) : (
                  <ChatAvatar name={selectedName} src={selectedAvatar} className="im-chat-avatar shrink-0" />
                )}
                <div className="im-chat-title">
                  <h2 title={selectedName}>
                    {selectedName}
                    {selection.channelType === 'group' && memberCounts.total > 0 ? <span className="im-chat-title-count">（{memberCounts.total}）</span> : null}
                  </h2>
                  <p>
                    <span>{selection.channelType === 'private'
                      ? i18n.t("私聊")
                      : selection.channelType === 'group'
                        ? i18n.t("群聊")
                        : i18n.t("频道")}</span>
                    {selection.channelType === 'channel' && selection.parent?.name ? <span>{selection.parent.name}</span> : null}
                    <code title={selection.id}>{selection.id}</code>
                    {isMobile ? (
                      <span
                        className="inline-flex max-w-[10rem] items-center truncate rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px] leading-none text-muted-foreground"
                        title={`${adapter} · ${endpointId}`}
                      >
                        <span className="truncate">{adapter} · {endpointId}</span>
                      </span>
                    ) : null}
                  </p>
                </div>
                {/* QQ keeps the header quiet: members, then 「更多」 with every setting of this conversation. */}
                <div className="im-chat-header-actions">
                  {showMemberDrawer && (
                    <GroupMembersDrawer
                      open={memberDrawerIsOpen}
                      onOpenChange={setMemberDrawerIsOpen}
                      memberCount={memberCounts.total}
                      side={isMobile ? 'bottom' : 'right'}
                    >
                      {({ Title, Description }) => renderMemberPanel(Title, Description)}
                    </GroupMembersDrawer>
                  )}
                  {showRightPanel && !narrowWorkspace && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="im-header-icon-button h-8 w-8"
                      onClick={() => setRightPanelExpanded((v) => !v)}
                      aria-expanded={rightPanelExpanded}
                      aria-label={rightPanelExpanded ? i18n.t("收起群成员") : i18n.t("展开群成员")}
                      title={rightPanelExpanded ? i18n.t("收起群成员") : i18n.t("展开群成员")}
                    >
                      {rightPanelExpanded ? <PanelRightClose className="h-4 w-4" aria-hidden /> : <PanelRightOpen className="h-4 w-4" aria-hidden />}
                    </Button>
                  )}
                  <ConversationSettingsSheet
                    adapter={adapter}
                    endpointId={endpointId}
                    endpoint={info?.endpoint}
                    selection={selection}
                    name={selectedName}
                    avatarSrc={selectedAvatar}
                    memberCount={memberCounts.total}
                    mode={mode}
                    side={isMobile ? 'bottom' : 'right'}
                    onOpenMembers={showRightPanel
                      ? () => { if (showMemberDrawer) setMemberDrawerIsOpen(true); else setRightPanelExpanded(true) }
                      : undefined}
                    onOpenAiTrace={() => setAiTraceOpen(true)}
                    onDeleteFriend={!readOnly && selection.channelType === 'private' && capabilities.deleteFriend ? () => void handleDeleteFriend() : undefined}
                    open={settingsFor === `${selection.channelType}:${selection.id}`}
                    onOpenChange={(next) => setSettingsFor(next ? `${selection.channelType}:${selection.id}` : null)}
                  />
                </div>
              </header>

              <ConversationAiTraceDrawer
                open={aiTraceOpen}
                onOpenChange={setAiTraceOpen}
                adapter={adapter}
                endpointId={endpointId}
                endpoint={info?.endpoint}
                selection={selection}
                conversationName={selectedName}
                developerMode={developerMode}
              />
              <MediaProxyProvider adapter={adapter} endpointId={endpointId}>
              <MemberNameProvider memberNameMap={memberNameMap}>
              <ForwardViewerProvider
                adapter={adapter}
                endpointId={endpointId}
                sceneType={selection.channelType}
                sceneId={selection.id}
              >
              <ReplyProvider messages={channelMessages} onJumpToMessage={handleJumpToMessage}>
              <ChatScrollArea
                conversationKey={draftKey}
                rows={channelMessages}
                hasMore={inboxMessagesEnabled && inboxMessagesHasMore}
                loadingOlder={inboxMessagesLoading}
                onLoadOlder={() => {
                  if (inboxMessages.length === 0) return
                  const oldest = Math.min(...inboxMessages.map((m) => m.timestamp))
                  if (!Number.isFinite(oldest)) return
                  void loadInboxMessages(oldest)
                }}
              >
                {inboxMessagesError ? <Alert variant="destructive"><AlertDescription>{i18n.t("消息历史读取失败：")}{inboxMessagesError}</AlertDescription></Alert> : null}
                {channelMessages.length === 0 && canShowReadEmpty(inboxMessagesLoading, inboxMessagesError) ? (
                  <div className="im-empty-state flex flex-col items-center justify-center flex-1 gap-2 text-muted-foreground text-sm py-12">
                    <MessageSquare className="h-10 w-10 opacity-35" />
                    <span>
                      {inboxMessagesEnabled ? i18n.t("暂无消息") : i18n.t("暂无消息，对方发送的消息会显示在此处")}
                    </span>
                  </div>
                ) : (
                  <div ref={messageStackRef} className="im-message-stack">
                    {channelMessages.map((m, index) => {
                      const dk = dayKey(m.timestamp)
                      const showDate = dk !== lastDay
                      if (showDate) lastDay = dk
                      // QQ: a time line opens each day and any pause longer than five minutes.
                      const previous = index > 0 ? channelMessages[index - 1] : undefined
                      const showTime = !showDate && previous !== undefined && m.timestamp - previous.timestamp > TIME_SEPARATOR_GAP_MS
                      const senderId = m.sender?.id ? String(m.sender.id) : ''
                      const senderRoleKind = !m.outgoing && selection.channelType === 'group' && senderId
                        ? memberRoleByUid.get(senderId)
                        : undefined
                      const senderRole = senderRoleKind === 'owner' || senderRoleKind === 'admin' ? senderRoleKind : undefined
                      const senderLabel = m.sender?.name || senderId
                      const platformId = messagePlatformId(m)
                      // The account's own messages: sent from here, or by the account elsewhere (QQ numbers: endpoint key = own uid).
                      const own = m.outgoing === true || (senderId !== '' && senderId === String(endpointId))
                      const recallable = recallKind !== null && platformId !== '' && canRecallMessage({
                        own,
                        timestamp: m.timestamp,
                        now: Date.now(),
                        channelType: selection.channelType,
                        selfRole: selection.channelType === 'group' ? memberRoleByUid.get(String(endpointId)) : undefined,
                        senderRole: senderRoleKind,
                        timeLimitSeconds: recallKind.timeLimitSeconds,
                      })
                      const recalled = platformId !== '' && recalledIds.has(platformId)
                      return (
                        <Fragment key={m.id}>
                          {showDate || showTime ? (
                            <div className="im-date-pill">
                              {showDate ? `${dayLabel(m.timestamp, i18n.locale)} ` : ''}
                              {new Date(m.timestamp).toLocaleTimeString(i18n.locale, { hour: '2-digit', minute: '2-digit' })}
                            </div>
                          ) : null}
                          {recalled ? (
                            <div className="im-date-pill" role="status">
                              {own ? i18n.t('你撤回了一条消息') : i18n.t('你撤回了「{0}」的一条消息', [senderLabel])}
                            </div>
                          ) : (
                          <ChatMessageRow
                            message={m}
                            avatars={{ sender: userAvatarUrl(adapter, senderId, m.sender?.avatar ?? avatarByUid.get(String(senderId))), self: selfAvatar, selfName: selfName }}
                            showSenderName={selection.channelType !== 'private'}
                            memberMenu={!m.outgoing && selection.channelType === 'group' && senderId ? memberMenuItems(senderId, senderLabel, senderRoleKind ?? 'unknown') : undefined}
                            developerMode={developerMode}
                            continued={continued[index] && !showDate}
                            highlighted={
                              highlightedRowId != null &&
                              (m.id === highlightedRowId ||
                                m.messageId === highlightedRowId ||
                                m.platformMessageId === highlightedRowId)
                            }
                            senderRole={senderRole}
                            reactions={reactionKind !== null && platformId ? reactionKind : undefined}
                            reactionCounts={reactionChips(reactionsFor(platformId), endpointId)}
                            qqFaces={usesQqNumbers(adapter)}
                            onReact={(emoji) => void reactToMessage(m, emoji)}
                            onRecall={recallable ? () => void recallMessage(m, own, senderLabel) : undefined}
                            onDismiss={dismissLocal}
                            onRestore={restoreLocal}
                            nativeQuote={nativeQuote}
                            onMention={!readOnly && selection.channelType !== 'private' ? (mention) => insertMention(mention) : undefined}
                            onQuote={(ref) => {
                              setQuoteDraft(ref)
                              setForwardDraft(null)
                            }}
                            onForward={(ref) => {
                              setForwardDraft(ref)
                              setQuoteDraft(null)
                            }}
                          />
                          )}
                        </Fragment>
                      )
                    })}
                  </div>
                )}
              </ChatScrollArea>
              </ReplyProvider>
              </ForwardViewerProvider>
              </MemberNameProvider>
              </MediaProxyProvider>

              {availability.mode === 'notice' ? (
                <div className="im-composer im-composer--notice flex flex-wrap items-center justify-between gap-2" role="note">
                  <span>{i18n.t(COMPOSER_NOTICE_COPY[availability.reason])}</span>
                  {availability.reason === 'offline' ? (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      {onStartAccount ? (
                        <Button size="sm" variant="secondary" disabled={startingAccount} aria-busy={startingAccount || undefined} onClick={onStartAccount}>
                          {startingAccount ? i18n.t('正在启动…') : i18n.t('启动账号')}
                        </Button>
                      ) : null}
                      <Button asChild size="sm" variant="ghost">
                        <Link to={endpointHref(adapter, endpointId, 'access')}>
                          {i18n.t('前往接入')}
                        </Link>
                      </Button>
                    </span>
                  ) : null}
                </div>
              ) : (
              <div
                className={cn('im-composer p-3 shrink-0 space-y-2', dragActive && 'is-drag-over')}
                onDragEnter={onComposerDragEnter}
                onDragOver={onComposerDragOver}
                onDragLeave={onComposerDragLeave}
                onDrop={onComposerDrop}
              >
                {dragActive ? (
                  <div className="im-composer-drop-hint" role="status">
                    <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span>{i18n.t("松开以添加图片或文件附件")}</span>
                  </div>
                ) : null}
                <input
                  ref={imageFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={onPickImageFile}
                />
                <input
                  ref={videoFileRef}
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={onPickVideoFile}
                />
                <input
                  ref={audioFileRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={onPickAudioFile}
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={onPickFile}
                />
                {(quoteDraft || forwardDraft) && (
                  <div className={cn('im-draft-reference', forwardDraft && 'im-draft-reference--forward')}>
                    <span className="im-draft-reference-icon">
                      {quoteDraft ? <Quote className="h-4 w-4" /> : <Forward className="h-4 w-4" />}
                    </span>
                    <span className="im-draft-reference-main">
                      <span className="im-draft-reference-title">
                        {quoteDraft ? (nativeQuoteDraft ? i18n.t("引用回复 · {0}", [quoteDraft.senderName]) : i18n.t("引用文本 · {0}", [quoteDraft.senderName])) : i18n.t("以文本转发 · {0}", [forwardDraft?.senderName])}
                      </span>
                      <span className="im-draft-reference-summary">
                        {quoteDraft?.summary ?? forwardDraft?.summary}
                      </span>
                      <span className="im-draft-reference-hint">
                        {nativeQuoteDraft ? i18n.t("发送时以平台原生引用回复原消息") : i18n.t("将作为纯文本摘要发送，不关联原消息")}
                      </span>
                    </span>
                    <button type="button" className="im-draft-reference-close" onClick={clearMessageDrafts} aria-label={quoteDraft ? (nativeQuoteDraft ? i18n.t("取消引用回复") : i18n.t("取消引用文本")) : i18n.t("取消以文本转发")}>
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                <div className="im-composer-tools flex flex-wrap items-center gap-1">
                  <Button
                    type="button"
                    variant={composerMode === 'markdown' ? 'secondary' : 'outline'}
                    size="sm"
                    className="im-tool-button h-8 px-2 text-xs"
                    title={i18n.t("Markdown 模式")}
                    aria-label={i18n.t("Markdown 模式")}
                    aria-pressed={composerMode === 'markdown'}
                    onClick={() => setComposerMode((mode) => (mode === 'markdown' ? 'plain' : 'markdown'))}
                  >
                    <Code2 className="w-3.5 h-3.5 mr-1" />
                    <span className="im-tool-label">Markdown</span>
                  </Button>
                  <ComposerEmojiPicker disabled={sending} onSelect={insertAtCursor} />
                  <ComposerAttachmentMenu
                    disabled={sending}
                    onImage={() => imageFileRef.current?.click()}
                    onVideo={() => videoFileRef.current?.click()}
                    onAudio={() => audioFileRef.current?.click()}
                    onFile={() => fileInputRef.current?.click()}
                    onMedia={(type) => setMediaPanel(type)}
                  />
                  <ComposerVoiceRecorder
                    disabled={sending}
                    onRecorded={(audio) => {
                      setComposerAttachments((prev) => [
                        ...prev,
                        {
                          id: createAttachmentId('audio'),
                          type: 'audio',
                          url: audio.url,
                          name: audio.name,
                          size: audio.size,
                          source: 'local',
                        },
                      ])
                    }}
                  />
                </div>
                {mediaPanel && (
                  <div className="im-media-panel flex flex-wrap items-end gap-2 p-2">
                    <Input
                      value={mediaUrl}
                      onChange={(e) => setMediaUrl(e.target.value)}
                      aria-label={
                        mediaPanel === 'image'
                          ? i18n.t("图片地址")
                          : mediaPanel === 'video'
                            ? i18n.t("视频地址")
                            : i18n.t("音频地址")
                      }
                      placeholder={
                        mediaPanel === 'image'
                          ? i18n.t("图片 URL 或 base64://…")
                          : mediaPanel === 'video'
                            ? i18n.t("视频直链 URL")
                            : i18n.t("音频直链 URL")
                      }
                      className="im-media-input flex-1 min-w-0 sm:min-w-[12rem] h-9 text-sm"
                      onKeyDown={(e) => {
                        if (shouldSubmitOnEnter(e, { allowShift: true })) {
                          e.preventDefault()
                          commitMediaUrl()
                        }
                      }}
                    />
                    <Button type="button" size="sm" className="im-insert-button" onClick={commitMediaUrl} disabled={!normalizeMediaUrlInput(mediaUrl, mediaPanel)}>
                      <Check className="w-3.5 h-3.5 mr-1" />
                      {i18n.t("插入")}</Button>
                  </div>
                )}
                {composerAttachments.length > 0 && (
                  <div className="im-attachment-tray">
                    {composerAttachments.map((item) => {
                      const thumbSrc = item.type === 'image' ? resolveMediaSrc(item.url, 'image') : undefined
                      if (item.type === 'image' && thumbSrc) {
                        return (
                          <div key={item.id} className="im-attachment-thumb-card" title={item.name}>
                            <img src={thumbSrc} alt={item.name} className="im-attachment-thumb-img" referrerPolicy="no-referrer" />
                            <button
                              type="button"
                              className="im-attachment-thumb-remove"
                              onClick={() => removeAttachment(item.id)}
                              aria-label={i18n.t("移除附件")}
                            >
                              <X className="h-3 w-3" aria-hidden />
                            </button>
                          </div>
                        )
                      }
                      return (
                        <div key={item.id} className="im-attachment-chip">
                          <span className="im-attachment-icon">
                            {item.type === 'image' ? (
                              <Image className="h-3.5 w-3.5" />
                            ) : item.type === 'video' ? (
                              <Video className="h-3.5 w-3.5" />
                            ) : item.type === 'audio' ? (
                              <Music className="h-3.5 w-3.5" />
                            ) : (
                              <FileText className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <span className="im-attachment-main">
                            <span className="im-attachment-name">{item.name}</span>
                            <span className="im-attachment-meta">
                              {item.source === 'local' ? i18n.t("本地附件") : i18n.t("URL 附件")} · {
                                item.type === 'video'
                                  ? i18n.t("视频")
                                  : item.type === 'audio'
                                    ? i18n.t("语音")
                                    : item.type === 'image'
                                      ? i18n.t("图片")
                                      : i18n.t("文件")
                              }{item.size != null ? ` · ${formatFileSize(item.size)}` : ''}
                            </span>
                          </span>
                          <button type="button" onClick={() => removeAttachment(item.id)} aria-label={i18n.t("移除附件")}>
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
                <div className="im-composer-row-wrap">
                  {mentionTrigger && mentionCandidates.length > 0 ? (
                    <ComposerMentionPopover
                      candidates={mentionCandidates}
                      activeIndex={safeMentionIndex}
                      onHoverIndex={setMentionActiveIndex}
                      onSelect={(candidate) => {
                        insertMention(
                          { target: candidate.uid, name: candidate.isAll ? i18n.t("全体成员") : candidate.name },
                          { start: mentionTrigger.start, end: mentionTrigger.end },
                        )
                      }}
                    />
                  ) : null}
                <div className="im-composer-row flex gap-2 items-end">
                  <Textarea
                    ref={textareaRef}
                    placeholder={
                      composerMode === 'markdown'
                        ? i18n.t('输入 Markdown 消息…')
                        : i18n.t('输入消息…')
                    }
                    aria-label={i18n.t('消息内容')}
                    value={msgContent}
                    onChange={(e) => {
                      const nextVal = e.target.value
                      setMsgContent(nextVal)
                      updateMentionTrigger(nextVal, e.target.selectionStart)
                    }}
                    onClick={(e) => {
                      updateMentionTrigger(e.currentTarget.value, e.currentTarget.selectionStart)
                    }}
                    onBlur={() => {
                      setMentionTrigger(null)
                    }}
                    onPaste={onPasteComposer}
                    onKeyDown={(e) => {
                      if (mentionTrigger && mentionCandidates.length > 0 && !isImeComposing(e)) {
                        if (e.key === 'ArrowDown') {
                          e.preventDefault()
                          setMentionActiveIndex((idx) => (idx + 1) % mentionCandidates.length)
                          return
                        }
                        if (e.key === 'ArrowUp') {
                          e.preventDefault()
                          setMentionActiveIndex((idx) => (idx - 1 + mentionCandidates.length) % mentionCandidates.length)
                          return
                        }
                        if (e.key === 'Enter' || e.key === 'Tab') {
                          e.preventDefault()
                          const picked = mentionCandidates[safeMentionIndex]
                          if (picked) {
                            insertMention(
                              { target: picked.uid, name: picked.isAll ? i18n.t("全体成员") : picked.name },
                              { start: mentionTrigger.start, end: mentionTrigger.end },
                            )
                          }
                          return
                        }
                        if (e.key === 'Escape') {
                          e.preventDefault()
                          setMentionTrigger(null)
                          return
                        }
                      }
                      // Enter that confirms an IME candidate (pinyin etc.) must not send the message.
                      if (shouldSubmitOnEnter(e)) {
                        e.preventDefault()
                        handleSendWithDrafts()
                      }
                    }}
                    className={cn('im-composer-textarea flex-1 min-h-[44px] max-h-[160px] text-sm resize-y bg-background', composerMode === 'markdown' ? 'font-mono' : 'font-sans')}
                    rows={2}
                  />
                  <Button
                    type="button"
                    className="im-send-button shrink-0 h-11 px-4 gap-2"
                    aria-busy={sending}
                    onClick={handleSendWithDrafts}
                    disabled={!canSend}
                  >
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    {i18n.t('发送')}
                  </Button>
                </div>
                </div>
                <p className="im-composer-hint text-xs text-muted-foreground">
                  {i18n.t('Enter 发送 · Shift+Enter 换行')}{composerMode === 'markdown' && <span> · Markdown</span>}
                </p>
              </div>
              )}
            </>
          )}

          {selection?.type === 'requests' && (
            <div className="im-system-page flex flex-col flex-1 min-h-0 overflow-hidden bg-card m-0 border-0 rounded-none">
              <header className="im-chat-header im-system-page-header px-4 py-3 flex items-center justify-between">
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <UserPlus size={18} />
                  {i18n.t("请求")}</h2>
                <Button
                  size="sm"
                  variant="secondary"
                  className="im-secondary-action"
                  disabled={requestsTab === 'history' ? inboxRequestsLoading : requestsLoading}
                  onClick={() => void (requestsTab === 'history' ? loadInboxRequests(false) : loadRequestsFromServer())}
                >
                  {i18n.t("刷新")}</Button>
              </header>
              <Tabs
                value={requestsTab}
                onValueChange={(v) => {
                  setRequestsTab(v as 'pending' | 'history')
                  if (v === 'history' && inboxRequests.length === 0 && !inboxRequestsLoading)
                    void loadInboxRequests(false)
                }}
                className="flex flex-col flex-1 min-h-0"
              >
                <TabsList className="im-tabs-list mx-3 mt-2 w-auto justify-start">
                  <TabsTrigger value="pending">{i18n.t("待处理")}</TabsTrigger>
                  <TabsTrigger value="history">{i18n.t("历史")}</TabsTrigger>
                </TabsList>
                <TabsContent value="pending" className="im-system-content flex-1 overflow-y-auto p-4 space-y-3 mt-0">
                  {requestsLoading ? <StatusState kind="loading" compact title={i18n.t("正在读取待处理请求…")} /> : null}
                  {requestsError ? <Alert variant="destructive"><AlertDescription>{i18n.t("请求读取失败：")}{requestsError}</AlertDescription></Alert> : null}
                  {requestList.length === 0 && canShowReadEmpty(requestsLoading, requestsError) && (
                    <div className="im-empty-state flex flex-col items-center justify-center py-16 gap-2 text-muted-foreground text-sm">
                      <UserPlus size={40} className="opacity-25" />
                      <span>{requestsAvailable === false ? i18n.t("此账号未提供请求管理，且未启用请求收件箱") : i18n.t("暂无未处理请求")}</span>
                    </div>
                  )}
                  {requestList.map((r) => (
                    <div key={r.platformRequestId} className="im-inbox-card border border-border/80 rounded-lg p-3 space-y-2 bg-background/50">
                      <div className="flex flex-wrap gap-2 text-sm">
                        <Badge>{r.type}</Badge>
                        <span>{i18n.t("来自 ")}{r.sender.name || r.sender.id}</span>
                        <span className="text-muted-foreground text-xs">
                          {new Date(r.timestamp).toLocaleString(i18n.locale)}
                        </span>
                      </div>
                      {r.comment && <p className="text-sm">{r.comment}</p>}
                      {!readOnly && <PendingRequestActions adapter={adapter} endpointKey={endpointId} request={r} reload={reloadPendingRequests} onDone={forgetRequest} />}
                    </div>
                  ))}
                </TabsContent>
                <TabsContent value="history" className="im-system-content flex-1 overflow-y-auto p-4 space-y-3 mt-0 min-h-0">
                  {inboxRequestsError ? <StatusState error={inboxRequestsError} compact onRetry={() => void loadInboxRequests(false)} /> : null}
                  {!inboxRequestsEnabled && canShowReadEmpty(inboxRequestsLoading, inboxRequestsError) && (
                    <div className="im-empty-state flex flex-col items-center justify-center py-12 gap-2 text-muted-foreground text-sm">
                      <span>{i18n.t("未启用统一收件箱，无历史记录")}</span>
                    </div>
                  )}
                  {inboxRequestsLoading && inboxRequests.length === 0 && (
                    <StatusState kind="loading" compact onRetry={() => void loadInboxRequests(false)} />
                  )}
                  {inboxRequestsEnabled && inboxRequests.length === 0 && canShowReadEmpty(inboxRequestsLoading, inboxRequestsError) && (
                    <div className="im-empty-state flex flex-col items-center justify-center py-12 gap-2 text-muted-foreground text-sm">
                      <span>{i18n.t("暂无请求历史")}</span>
                    </div>
                  )}
                  {inboxRequests.length > 0 && (
                    <>
                      {inboxRequests.map((r) => (
                        <div key={r.id} className="im-inbox-card border border-border/80 rounded-lg p-3 space-y-1 text-sm bg-background/50">
                          <div className="flex flex-wrap gap-2">
                            <Badge variant="outline">{r.type}</Badge>
                            <span>{r.sender_name || r.sender_id}</span>
                            <span className="text-muted-foreground text-xs">
                              {new Date(r.created_at).toLocaleString(i18n.locale)}
                            </span>
                            {r.resolved ? <Badge variant="secondary">{i18n.t("已处理")}</Badge> : null}
                          </div>
                          {r.comment && <p className="text-muted-foreground text-sm">{r.comment}</p>}
                        </div>
                      ))}
                      <div className="flex justify-center pt-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={inboxRequestsLoading || !inboxRequestsHasMore}
                          onClick={() => void loadInboxRequests(true)}
                        >
                          {inboxRequestsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : inboxRequestsHasMore ? i18n.t("加载更多") : i18n.t("没有更多记录")}
                        </Button>
                      </div>
                    </>
                  )}
                </TabsContent>
              </Tabs>
            </div>
          )}

          {selection?.type === 'notices' && (
            <div className="im-system-page flex flex-col flex-1 min-h-0 overflow-hidden bg-card m-0 border-0 rounded-none">
              <header className="im-chat-header im-system-page-header px-4 py-3 flex items-center justify-between">
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <Bell size={18} />
                  {i18n.t("通知")}</h2>
                <Button
                  size="sm"
                  variant="secondary"
                  className="im-secondary-action"
                  onClick={() => void refreshNotices()}
                >
                  {i18n.t("刷新")}</Button>
              </header>
              <Tabs
                value={noticesTab}
                onValueChange={(v) => {
                  setNoticesTab(v as 'unread' | 'history')
                  if (v === 'history' && inboxNotices.length === 0 && !inboxNoticesLoading)
                    void loadInboxNotices(false)
                }}
                className="flex flex-col flex-1 min-h-0"
              >
                <TabsList className="im-tabs-list mx-3 mt-2 w-auto justify-start">
                  <TabsTrigger value="unread">{i18n.t("未读")}</TabsTrigger>
                  <TabsTrigger value="history">{i18n.t("历史")}</TabsTrigger>
                </TabsList>
                <TabsContent value="unread" className="im-system-content flex-1 overflow-y-auto p-4 space-y-3 mt-0">
                  {noticesLoading ? <StatusState kind="loading" compact title={i18n.t("正在读取通知…")} /> : null}
                  {noticesError ? <Alert variant="destructive"><AlertDescription>{i18n.t("通知读取失败：")}{noticesError}</AlertDescription></Alert> : null}
                  {noticeList.length === 0 && canShowReadEmpty(noticesLoading, noticesError) && (
                    <div className="im-empty-state flex flex-col items-center justify-center py-16 gap-2 text-muted-foreground text-sm">
                      <Bell size={40} className="opacity-25" />
                      <span>{noticesAvailable === false ? i18n.t("此实例未启用通知收件箱") : i18n.t("暂无未读通知")}</span>
                    </div>
                  )}
                  {noticeList.map((n) => (
                    <div
                      key={n.id}
                      className="im-inbox-card border border-border/80 rounded-lg p-3 flex justify-between gap-2 bg-background/50"
                    >
                      <div className="min-w-0">
                        <Badge className="mb-1">{n.noticeType}</Badge>
                        <p className="text-xs text-muted-foreground font-mono truncate max-w-md">
                          {n.payload.slice(0, 200)}
                        </p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {new Date(n.timestamp).toLocaleString(i18n.locale)}
                        </p>
                      </div>
                      {!readOnly && <NoticeReadAction adapter={adapter} endpointKey={endpointId} id={n.id} reload={reloadUnreadNotices} onDone={forgetNotice} />}
                    </div>
                  ))}
                </TabsContent>
                <TabsContent value="history" className="im-system-content flex-1 overflow-y-auto p-4 space-y-3 mt-0 min-h-0">
                  {inboxNoticesError ? <StatusState error={inboxNoticesError} compact onRetry={() => void loadInboxNotices(false)} /> : null}
                  {!inboxNoticesEnabled && canShowReadEmpty(inboxNoticesLoading, inboxNoticesError) && (
                    <div className="im-empty-state flex flex-col items-center justify-center py-12 gap-2 text-muted-foreground text-sm">
                      <span>{i18n.t("未启用统一收件箱，无历史记录")}</span>
                    </div>
                  )}
                  {inboxNoticesLoading && inboxNotices.length === 0 && (
                    <StatusState kind="loading" compact onRetry={() => void loadInboxNotices(false)} />
                  )}
                  {inboxNoticesEnabled && inboxNotices.length === 0 && canShowReadEmpty(inboxNoticesLoading, inboxNoticesError) && (
                    <div className="im-empty-state flex flex-col items-center justify-center py-12 gap-2 text-muted-foreground text-sm">
                      <span>{i18n.t("暂无通知历史")}</span>
                    </div>
                  )}
                  {inboxNotices.length > 0 && (
                    <>
                      {inboxNotices.map((n) => (
                        <div key={n.id} className="im-inbox-card border border-border/80 rounded-lg p-3 space-y-1 text-sm bg-background/50">
                          <div className="flex flex-wrap gap-2">
                            <Badge variant="outline">{n.type}</Badge>
                            <span className="text-muted-foreground text-xs">
                              {new Date(n.created_at).toLocaleString(i18n.locale)}
                            </span>
                          </div>
                          <p className="text-muted-foreground font-mono text-xs truncate max-w-full">
                            {String(n.payload ?? '').slice(0, 200)}
                          </p>
                        </div>
                      ))}
                      <div className="flex justify-center pt-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={inboxNoticesLoading || !inboxNoticesHasMore}
                          onClick={() => void loadInboxNotices(true)}
                        >
                          {inboxNoticesLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : inboxNoticesHasMore ? i18n.t("加载更多") : i18n.t("没有更多记录")}
                        </Button>
                      </div>
                    </>
                  )}
                </TabsContent>
              </Tabs>
            </div>
          )}

          {!selection && (
            <div className="im-empty-state im-empty-state--hero flex flex-col items-center justify-center flex-1 gap-3 text-muted-foreground px-6 text-center">
              <MessageSquare className="h-14 w-14 opacity-20" />
              <p className="text-sm font-medium text-foreground/80">{i18n.t("选择会话或查看请求 / 通知")}</p>
              <p className="text-xs max-w-sm">
                {i18n.t("在左侧选择好友、群或频道查看消息并发送内容；也可以查看请求与通知。")}</p>
            </div>
          )}
        </div>

        {showRightPanel && !narrowWorkspace && (
          <aside
            className={cn('im-right-panel im-right-visible', !rightPanelExpanded && 'is-collapsed')}
            aria-hidden={!rightPanelExpanded || undefined}
            inert={!rightPanelExpanded ? true : undefined}
          >
            {renderMemberPanel('h3', 'p')}
          </aside>
        )}
      </div>
      {ConfirmDialogHost}
    </div>
    </MessageDiagnosticsProvider>
  )
}

export function EndpointDetailPage() {
  const { adapter = '', endpointId = '' } = useParams<{ adapter?: string; endpointId?: string }>()
  const navigate = useNavigate()
  return (
    <EndpointWorkspaceView
      target={{
        adapter: decodeURIComponent(adapter),
        endpointId: decodeURIComponent(endpointId),
      }}
      onBack={() => navigate(`/scope/${encodeURIComponent(decodeURIComponent(adapter))}`)}
    />
  )
}

export default EndpointDetailPage
