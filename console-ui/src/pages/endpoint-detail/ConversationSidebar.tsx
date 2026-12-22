import { memo, useState } from 'react'
import { useI18n } from '../../i18n'
import { Link } from 'react-router-dom'
import type { ConversationListNotice } from './conversation-list-notice.mjs'
import { ArrowLeft, MessageSquarePlus, RefreshCw, Search } from 'lucide-react'
import { Button, cn, Input } from '@zhin.js/console-ui'
import { StatusState } from '../../components/StatusState'
import type { ConversationChannelType, SidebarSelection } from './types'
import type { ConversationSection as ConversationSectionType, ConversationSectionId } from './types'
import { ConversationSection } from './ConversationSection'
import type { ChatMenuItem } from './ChatContextMenu'
import { SystemInboxSection } from './SystemInboxSection'

interface ConversationSidebarProps {
  /** Adapter identifier used as fallback for the back link when backHref is omitted. */
  adapter?: string
  /** Account / endpoint identifier shown in the compact identity chip so multi-account users never lose context. */
  endpointId?: string
  /** Target href for the sidebar's back button (e.g. account overview `/scope/:adapter/:endpoint`). */
  backHref?: string
  /** Accessible label for the sidebar's back button. */
  backLabel?: string
  /** Why the account status could not be read (the failure itself; classified by StatusState). */
  loadErr: unknown
  listLoading: boolean
  listNotice: ConversationListNotice | null
  listSearch: string
  onListSearchChange: (value: string) => void
  conversationSections: ConversationSectionType[]
  sectionCollapsed: Record<ConversationSectionId, boolean>
  systemSectionCollapsed: boolean
  onToggleSection: (id: ConversationSectionId) => void
  onToggleSystemSection: () => void
  selection: SidebarSelection | null
  onSelectChannel: (entry: ConversationSectionType['entries'][number]) => void
  /** Right-click menu of a conversation row. */
  conversationMenu?: (entry: ConversationSectionType['entries'][number]) => readonly ChatMenuItem[]
  onSelectRequests: () => void
  onSelectNotices: () => void
  requestCount: number
  noticeCount: number
  onRefresh: () => void
  /** Re-reads the account status after a failure. */
  onRetryInfo?: () => void
  /** The current day (`dayKey`): the rows' times are worded relative to it. */
  today?: string
}

/**
 * The account chat's conversation list — the only full one (概览 shows a summary). On a phone it is
 * the first pane and fills the workspace; picking a conversation opens the chat pane (and writes the
 * URL, so back returns here). Account switching and the connection test live in the page header and
 * the 接入 tab, not here. Memoized: typing in the composer must not render the whole list again.
 */
export const ConversationSidebar = memo(function ConversationSidebar({
  adapter,
  endpointId,
  backHref,
  backLabel,
  loadErr,
  listLoading,
  listNotice,
  listSearch,
  onListSearchChange,
  conversationSections,
  sectionCollapsed,
  systemSectionCollapsed,
  onToggleSection,
  onToggleSystemSection,
  selection,
  onSelectChannel,
  conversationMenu,
  onSelectRequests,
  onSelectNotices,
  requestCount,
  noticeCount,
  onRefresh,
  onRetryInfo,
  today,
}: ConversationSidebarProps) {
  const i18n = useI18n()
  const [directOpen, setDirectOpen] = useState(false)
  const [directType, setDirectType] = useState<ConversationChannelType>('private')
  const [directId, setDirectId] = useState('')
  const selectionKey =
    selection?.type === 'channel' ? `${selection.channelType}-${selection.id}` : null

  const submitDirectSession = (event: React.FormEvent) => {
    event.preventDefault()
    const targetId = directId.trim()
    if (!targetId) return
    onSelectChannel({
      id: targetId,
      name: targetId,
      channelType: directType,
      unreadCount: 0,
    })
    setDirectId('')
    setDirectOpen(false)
  }

  const total = conversationSections.reduce((sum, section) => sum + section.entries.length, 0)
  const hasVisibleSections = total > 0
  const isSearchEmpty = listSearch.trim() && !hasVisibleSections && !listLoading && listNotice?.tone !== 'error'
  const resolvedBackHref = backHref ?? (adapter ? `/scope/${encodeURIComponent(adapter)}` : undefined)
  const resolvedBackLabel = backLabel ?? (backHref ? i18n.t('返回账号概览') : i18n.t('返回适配器页'))

  return (
    <nav className="channel-sidebar im-sidebar" aria-label={i18n.t('会话列表')}>
      <div className="im-sidebar-header">
        <div className="flex min-w-0 items-center gap-1.5">
          {resolvedBackHref ? (
            <Button variant="ghost" size="icon" className="im-header-icon-button h-8 w-8 shrink-0" asChild>
              <Link to={resolvedBackHref} aria-label={resolvedBackLabel} title={resolvedBackLabel}>
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Button>
          ) : null}
          <div className="min-w-0 flex flex-col">
            <h2 className="im-sidebar-title">
              {i18n.t('会话')}
              {!listLoading ? <span className="im-sidebar-count">{total}</span> : null}
            </h2>
            {adapter && endpointId ? (
              <span
                className="inline-flex max-w-full items-center gap-1 truncate font-mono text-[11px] leading-tight text-muted-foreground"
                title={`${adapter} · ${endpointId}`}
              >
                <span className="truncate">{adapter}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{endpointId}</span>
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant={directOpen ? 'secondary' : 'ghost'}
            size="icon"
            className="im-header-icon-button h-8 w-8"
            onClick={() => setDirectOpen(open => !open)}
            aria-expanded={directOpen}
            aria-label={i18n.t('按 ID 发起会话')}
            title={i18n.t('按 ID 发起会话')}
          >
            <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon" className="im-header-icon-button h-8 w-8" onClick={onRefresh} disabled={listLoading}
            aria-label={i18n.t('刷新列表')} title={i18n.t('刷新列表')}>
            <RefreshCw className={cn('h-4 w-4', listLoading && 'animate-spin')} />
          </Button>
        </div>
      </div>

      {directOpen ? (
        <form onSubmit={submitDirectSession} className="border-b border-border/60 bg-muted/30 px-3 py-2.5 space-y-2" aria-label={i18n.t('按 ID 发起会话')}>
          <div className="flex items-center gap-1" role="group" aria-label={i18n.t('会话类型')}>
            {([
              ['private', '私聊'],
              ['group', '群聊'],
              ['channel', '频道'],
            ] as const).map(([kind, label]) => (
              <Button
                key={kind}
                type="button"
                size="sm"
                variant={directType === kind ? 'secondary' : 'ghost'}
                aria-pressed={directType === kind}
                className="h-7 flex-1 px-2 text-xs"
                onClick={() => setDirectType(kind)}
              >
                {i18n.t(label)}
              </Button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <Input
              value={directId}
              onChange={(e) => setDirectId(e.target.value)}
              aria-label={i18n.t('目标会话 ID')}
              placeholder={i18n.t('输入目标 ID…')}
              className="h-8 flex-1 text-xs"
              autoFocus
            />
            <Button type="submit" size="sm" className="h-8 shrink-0 px-2.5 text-xs" disabled={!directId.trim()}>
              {i18n.t('打开')}
            </Button>
          </div>
        </form>
      ) : null}

      <div className="im-sidebar-search">
        <Search className="im-sidebar-search-icon h-4 w-4" aria-hidden />
        <Input
          value={listSearch}
          onChange={(e) => onListSearchChange(e.target.value)}
          aria-label={i18n.t("搜索会话")}
          placeholder={i18n.t("搜索会话名称或 ID")}
          className="im-sidebar-search-input h-9 text-sm pl-10 border-0 shadow-none bg-transparent focus-visible:ring-0"
        />
      </div>

      {loadErr ? (
        <div className="im-sidebar-notice" role="alert">
          <p className="text-xs text-muted-foreground mb-2">{i18n.t('读取账号状态失败。会话与其他页签仍可使用。')}</p>
          <StatusState error={loadErr} compact onRetry={onRetryInfo} />
        </div>
      ) : null}

      <div className="im-sidebar-list">
        {listLoading && (
          <div className="px-3 py-2" role="status" aria-label={i18n.t('正在读取会话')}>
            <StatusState kind="loading" compact onRetry={onRefresh} />
          </div>
        )}

        {!listLoading && listNotice && (
          <div className="px-3 py-2 mb-1 text-xs leading-relaxed" role={listNotice.tone === 'error' ? 'alert' : 'status'}>
            <p className={listNotice.tone === 'error' ? 'text-destructive' : listNotice.tone === 'warning' ? 'text-warning' : 'text-muted-foreground'}>{listNotice.text}</p>
            {listNotice.details && <details className="mt-2 text-muted-foreground"><summary className="cursor-pointer">{i18n.t("技术详情")}</summary><p className="mt-2 break-words">{listNotice.details}</p></details>}
          </div>
        )}

        {isSearchEmpty && (
          <p className="text-xs text-muted-foreground px-3 py-8 text-center">
            {i18n.t("无匹配「")}{listSearch.trim()}」
          </p>
        )}

        {!listLoading &&
          conversationSections.map((section) => (
            <ConversationSection
              key={section.id}
              section={section}
              suppressEmpty={!!listNotice}
              collapsed={sectionCollapsed[section.id] ?? false}
              onToggle={() => onToggleSection(section.id)}
              selectionKey={selectionKey}
              onSelectEntry={onSelectChannel}
              adapter={adapter}
              entryMenu={conversationMenu}
              today={today}
            />
          ))}

        <SystemInboxSection
          selection={selection}
          requestCount={requestCount}
          noticeCount={noticeCount}
          collapsed={systemSectionCollapsed}
          onToggle={onToggleSystemSection}
          onSelectRequests={onSelectRequests}
          onSelectNotices={onSelectNotices}
        />
      </div>
    </nav>
  )
})
