import { memo, type ElementType } from 'react'
import { Crown, Loader2, RefreshCw, Search, Shield, User } from 'lucide-react'
import { Badge, Button, cn, Input } from '@zhin.js/console-ui'
import { translate } from '../../i18n/locale.mjs'
import { useI18n } from '../../i18n'
import { ChatAvatar } from './ChatAvatar'
import { ChatContextMenu, type ChatMenuItem } from './ChatContextMenu'
import { userAvatarUrl } from './chat-avatar-model.mjs'

export type MemberRoleKind = 'owner' | 'admin' | 'member'

export interface MemberPanelEntry {
  uid: string
  name: string
  role: string
  index: number
}

export type MemberMenuItems = (uid: string, name: string, roleKind: MemberRoleKind | 'unknown') => ChatMenuItem[]

export function memberRoleKind(raw: string): MemberRoleKind {
  const role = raw.trim().toLowerCase()
  if (role === 'owner' || role === 'leader') return 'owner'
  if (role === 'admin' || role === 'administrator') return 'admin'
  return 'member'
}

function memberRoleLabel(role: string, locale: 'zh-CN' | 'en' = 'zh-CN'): string {
  if (role === 'owner' || role === 'leader') return translate(locale, "群主")
  if (role === 'admin' || role === 'administrator') return translate(locale, "管理")
  return translate(locale, "成员")
}

interface MemberCardProps {
  uid: string
  name: string
  role: string
  avatar: string | null
  menuItems: MemberMenuItems
  /** Double click mentions the member; absent when the chat is read-only. */
  onMention?: (uid: string, name: string) => void
}

const MemberCard = memo(function MemberCard({ uid, name, role, avatar, menuItems, onMention }: MemberCardProps) {
  const i18n = useI18n()
  const roleKind = memberRoleKind(role)
  return (
    <ChatContextMenu items={menuItems(uid, name, roleKind)} label={i18n.t("{0} 的操作", [name])}>
      {({ menuButton, Trigger }) => (
        <div className="im-member-card-wrap">
        <Trigger asChild>
        <div
          tabIndex={-1}
          className={cn('im-member-card text-xs', `im-member-card--${roleKind}`)}
          onDoubleClick={onMention ? () => onMention(uid, name) : undefined}
        >
          <div className="im-member-card-main">
            <ChatAvatar name={name} src={avatar} className="im-member-avatar" />
            <span className="im-member-identity">
              <span className="im-member-name-row">
                <span className="im-member-name" title={name}>{name}</span>
                {roleKind !== 'member' ? (
                  <span className={cn('im-meta-role', roleKind === 'owner' ? 'im-meta-role--owner' : 'im-meta-role--admin')} title={memberRoleLabel(role, i18n.locale)}>
                    {roleKind === 'owner' ? <Crown className="h-3 w-3" aria-hidden /> : <Shield className="h-3 w-3" aria-hidden />}
                    {memberRoleLabel(role, i18n.locale)}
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
})

/** Like QQ: one list, 群主 first, then 管理员, then members (no role tabs or counts per role). */
const ROLE_RANK = { owner: 0, admin: 1, member: 2 } as const

/**
 * Member list and moderation, shown as the right column on wide screens and in a drawer below 900px.
 * Memoized: a large group has hundreds of rows, which typing a message must not render again.
 */
export const MemberPanel = memo(function MemberPanel({ Title, Description, adapter, members, avatarByUid, loading, failed, search, onSearchChange, onReload, menuItems, onMention }: {
  /** Heading elements: in the drawer the title doubles as its accessible name. */
  Title: ElementType
  Description: ElementType
  adapter: string
  members: readonly MemberPanelEntry[]
  avatarByUid: ReadonlyMap<string, string>
  loading: boolean
  failed: boolean
  search: string
  onSearchChange: (value: string) => void
  onReload: () => void
  menuItems: MemberMenuItems
  onMention?: (uid: string, name: string) => void
}) {
  const i18n = useI18n()
  const query = search.trim().toLowerCase()
  const shown = members
    .filter((m) => !query || `${m.uid} ${m.name} ${m.role}`.toLowerCase().includes(query))
    .map((member, index) => ({ member, index, rank: ROLE_RANK[memberRoleKind(member.role)] }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ member }) => member)
  return (
    <>
      <div className="im-right-header p-3 border-b border-border/60">
        <div className="im-member-panel-title items-center">
          <div className="min-w-0 flex items-center gap-2">
            <Title className="text-sm font-semibold">{i18n.t("群成员")}</Title>
            <Description className="sr-only">{i18n.t("群成员")}</Description>
            <Badge variant="secondary" className="im-member-total">
              {members.length}
            </Badge>
          </div>
          <Button
            size="icon"
            variant="ghost"
            className="im-header-icon-button h-7 w-7 shrink-0"
            onClick={onReload}
            disabled={loading}
            aria-label={i18n.t("刷新成员列表")}
            title={i18n.t("刷新成员列表")}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} aria-hidden />
          </Button>
        </div>
      </div>
      <div className="im-right-actions p-2 border-b border-border/60">
        <div className="im-member-search">
          <Search className="h-3.5 w-3.5" />
          <Input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label={i18n.t("搜索成员")}
            placeholder={i18n.t("搜索成员昵称、ID 或角色")}
            className="h-8 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0"
          />
        </div>
      </div>
      <div className="im-member-list flex-1 overflow-y-auto p-2 space-y-1 min-h-0">
        {shown.length === 0 && (
          <div className="im-member-empty">
            <User className="h-8 w-8 opacity-30" />
            <span>{loading ? i18n.t("正在加载成员") : failed ? i18n.t("成员加载失败，请点击「加载成员」重试") : i18n.t("暂无匹配成员")}</span>
            {members.length === 0 ? (
              <Button
                size="sm"
                variant="secondary"
                className="im-secondary-action mt-2"
                onClick={onReload}
                disabled={loading}
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
                {i18n.t("加载成员")}
              </Button>
            ) : null}
          </div>
        )}
        {shown.map((item) => (
          <MemberCard
            key={`${item.uid}-${item.index}`}
            uid={item.uid}
            name={item.name}
            role={item.role}
            avatar={userAvatarUrl(adapter, item.uid, avatarByUid.get(item.uid))}
            menuItems={menuItems}
            onMention={onMention}
          />
        ))}
      </div>
    </>
  )
})
