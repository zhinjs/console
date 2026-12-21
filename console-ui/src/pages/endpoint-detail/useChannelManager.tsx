import { useI18n } from '../../i18n'
import { conversationListNotice, listUnsupported, type ConversationListNotice } from './conversation-list-notice.mjs'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Hash, MessageSquare, User, Users } from 'lucide-react'
import { useToast } from '../../components/toast'
import { ENDPOINT_RPC, SIDE_EVENT_PUSH } from '../../contracts/zhin-console'
import { requestConsole } from '../../utils/console-rpc'
import { outcomeUnknown, statusFromError } from '../../components/status-state-model.mjs'
import type {
  ChannelParentRef,
  ConversationChannelType,
  ConversationEntry,
  ConversationSection,
  ConversationSectionId,
  EndpointInfo,
  SidebarSelection,
} from './types'
import { useInboxCacheScope } from '../../utils/useInboxCacheScope'
import { listInboxCache, isInboxCacheScopeActive } from '../../utils/inbox-cache'
import {
  adapterSupportsChannels,
  adapterSupportsPrivateGroups,
  resolveEndpointCapabilities,
  sectionEmptyHint,
} from '../../utils/endpoint-adapter'
import { subscribeEndpointPush } from '../../utils/endpoint-push'
import {
  buildMetadataIndex,
  conversationKey,
  ingestInboxRow,
  previewFromMessageContent,
  unreadCountForConversation,
  type ConversationMetaIndex,
  type ConversationNameIndex,
} from './conversation-metadata'
import {
  channelNameFromMessagePayload,
  channelEntryFromPushPayload,
  displayNameForConversation,
  fetchEndpointChannelCatalog,
  normalizeFriendRecord,
  normalizeGroupRecord,
  pickLabel,
  toConsoleChannelParent,
  mergeInboxSessions,
  type ChannelsEntry,
  type FriendsEntry,
  type GroupsEntry,
} from './conversation-labels'
import { setLastReadAt } from './conversation-read-state'
import { getApiBase } from '../../utils/auth'
import {
  applyConversationPrefs, hideConversation as hideInPrefs, readConversationPrefs, togglePinned as togglePinnedInPrefs,
  writeConversationPrefs, type ConversationPrefs,
} from './conversation-list-prefs.mjs'
import { chatRequestKey } from './chat-workspace-model.mjs'

/** What one read of the conversation lists found; `aborted` when the read itself threw. */
interface ListOutcome { total: number; errors: string[]; causes: unknown[]; historyOnly?: boolean; aborted?: true }

interface ChannelEntry {
  id: string
  name: string
  channelType: ConversationChannelType
  parent?: ChannelParentRef
  /** Picture the Host listed for this conversation. */
  avatar?: string
}

function normalizeList<T>(items: unknown[], map: (raw: Record<string, unknown>) => T): T[] {
  return items
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map(map)
}

const SECTION_TITLES: Record<ConversationSectionId, string> = {
  private: '私聊',
  group: '群聊',
  channel: '频道',
}

function sortByRecent(entries: ConversationEntry[]): ConversationEntry[] {
  return [...entries].sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0))
}

export function useChannelManager(params: {
  adapter: string
  endpointId: string
  info: EndpointInfo | null
  initialChannelType?: ConversationChannelType
  initialChannelId?: string
  /** 请求 / 通知 asked for by the URL (account chat). */
  initialView?: 'requests' | 'notices'
}) {
  const i18n = useI18n()
  const { adapter, endpointId, info, initialChannelType, initialChannelId, initialView } = params
  const cacheScope = useInboxCacheScope()
  const { success, error: toastError, warning } = useToast()

  const [friends, setFriends] = useState<FriendsEntry[]>([])
  const [groups, setGroups] = useState<GroupsEntry[]>([])
  // Group ids the account's own group list returned (null: not read, unsupported or failed). A group
  // only known from history and absent here was left: the chat shows its history without a composer.
  // `at`: when the list was read. A group whose messages are newer than that was joined since.
  const [groupRoster, setGroupRoster] = useState<{ ids: ReadonlySet<string>; at: number } | null>(null)
  const [channelList, setChannelList] = useState<ChannelsEntry[]>([])
  const [listLoading, setListLoading] = useState(false)
  // What the last list read found; the notice is worded from it and the account's connection state, so a
  // change of `connected` rewords the notice without reading every list again (#64 `chat-list-double-load`).
  const [listOutcome, setListOutcome] = useState<ListOutcome | null>(null)
  /** Lists this adapter says it does not have (e.g. sandbox channels): their sections are hidden, not reported. */
  const [unsupportedLists, setUnsupportedLists] = useState<ReadonlySet<ConversationSectionId>>(() => new Set())
  const [metaIndex, setMetaIndex] = useState<ConversationMetaIndex>(new Map())
  // 置顶 / 从列表移除 (this browser only) and a counter that re-reads unread counts after 标为已读.
  const [listPrefs, setListPrefs] = useState<ConversationPrefs>(() => readConversationPrefs(getApiBase(), adapter, endpointId))
  const [readVersion, setReadVersion] = useState(0)
  useEffect(() => { setListPrefs(readConversationPrefs(getApiBase(), adapter, endpointId)) }, [adapter, endpointId])
  const updateListPrefs = useCallback((change: (prefs: ConversationPrefs) => ConversationPrefs) => {
    setListPrefs(previous => {
      const next = change(previous)
      writeConversationPrefs(getApiBase(), adapter, endpointId, next)
      return next
    })
  }, [adapter, endpointId])
  const [nameIndex, setNameIndex] = useState<ConversationNameIndex>(new Map())

  const requested = useMemo((): SidebarSelection | null =>
    initialChannelType && initialChannelId
      ? { type: 'channel', id: initialChannelId, name: initialChannelId, channelType: initialChannelType }
      : initialView ? { type: initialView } : null,
  [initialChannelType, initialChannelId, initialView])
  const requestedKey = chatRequestKey(requested)
  const [selection, setSelection] = useState<SidebarSelection | null>(() => requested)
  // The URL is the source of truth of the account chat: back / forward (or a link) that asks for
  // another conversation selects it. A click selects first and then writes the URL, so the full
  // entry (display name, channel parent) is kept when the request catches up.
  const appliedRequest = useRef(requestedKey)
  useEffect(() => {
    if (appliedRequest.current === requestedKey) return
    appliedRequest.current = requestedKey
    setSelection((current) => (chatRequestKey(current) === requestedKey ? current : requested))
  }, [requestedKey, requested])
  const previousCacheScope = useRef(cacheScope)
  useEffect(() => {
    if (previousCacheScope.current !== cacheScope) setSelection(null)
    previousCacheScope.current = cacheScope
    setListOutcome(null)
    setFriends([]); setGroups([]); setGroupRoster(null); setChannelList([]); setMetaIndex(new Map()); setNameIndex(new Map())
  }, [cacheScope])

  const [listSearch, setListSearch] = useState('')
  const [sectionCollapsed, setSectionCollapsed] = useState<Record<ConversationSectionId, boolean>>({
    private: false,
    group: false,
    channel: false,
  })
  const [systemSectionCollapsed, setSystemSectionCollapsed] = useState(false)

  const loadChannelsFromInbox = useCallback(async (): Promise<ChannelEntry[]> => {
    const byKey = new Map<
      string,
      {
        id: string
        name: string
        channelType: ConversationChannelType
        ts: number
        parent?: ChannelParentRef
      }
    >()
    const upsert = (
      channelType: string,
      channelId: string,
      name: string | null | undefined,
      ts: number,
      parent?: ChannelParentRef,
    ) => {
      if (channelType !== 'private' && channelType !== 'group' && channelType !== 'channel') return
      const scope = channelType as ConversationChannelType
      const key = `${scope}:${channelId}`
      const prev = byKey.get(key)
      const safeTs = Number(ts) || 0
      const label = name?.trim() || String(channelId)
      if (!prev || safeTs > prev.ts) {
        byKey.set(key, {
          id: String(channelId),
          name: label,
          channelType: scope,
          ts: safeTs,
          ...(parent ? { parent } : {}),
        })
      } else if (parent && !prev.parent) {
        byKey.set(key, { ...prev, parent })
      }
    }

    try {
      const result = await requestConsole<{
        rows: Array<{
          channel_id: string
          channel_type: string
          channel_name?: string | null
          channel_parent_type?: string | null
          channel_parent_id?: string | null
          sender_name: string | null
          created_at: number
        }>
      }>({
        type: 'db:select',
        table: 'unified_inbox_message',
        page: 1,
        pageSize: 200,
        where: { adapter, endpoint_id: endpointId },
      })
      for (const row of result.rows ?? []) {
        const channelType = String(row.channel_type)
        const channelId = String(row.channel_id)
        const name =
          channelType === 'private'
            ? row.sender_name
            : pickLabel(row.channel_name) ?? undefined
        const parent = toConsoleChannelParent({
          type: row.channel_parent_type ?? undefined,
          id: row.channel_parent_id ?? undefined,
        })
        const displayName =
          channelType === 'channel' && parent?.name && name && !name.includes(parent.name)
            ? `${parent.name} / ${name}`
            : name
        upsert(channelType, channelId, displayName, row.created_at, parent)
      }
    } catch {
      // inbox DB not available
    }

    if (byKey.size === 0) {
      const cached = await listInboxCache(adapter, endpointId, 'message')
      if (!isInboxCacheScopeActive(cacheScope)) return []
      for (const rec of cached) {
        const d = rec.payload
        const channelId = String(d.channelId ?? d.channel_id ?? '')
        const channelType = String(d.channelType ?? d.channel_type ?? 'private')
        const name = channelNameFromMessagePayload(d, channelType)
        const parent = toConsoleChannelParent(
          (d.parent as { type?: string; id?: string; name?: string } | undefined) ??
            ((d.channel as { parent?: { type?: string; id?: string; name?: string } } | undefined)
              ?.parent),
        )
        upsert(channelType, channelId, name, Number(d.timestamp ?? rec.updatedAt), parent)
      }
    }

    return [...byKey.values()]
      .sort((a, b) => b.ts - a.ts)
      .map(({ id, name, channelType, parent }) =>
        parent ? { id, name, channelType, parent } : { id, name, channelType },
      )
  }, [adapter, endpointId, cacheScope])

  const refreshMetadata = useCallback(async () => {
    const { meta, names } = await buildMetadataIndex(adapter, endpointId, requestConsole, i18n.locale)
    if (!isInboxCacheScopeActive(cacheScope)) return
    setMetaIndex(meta)
    setNameIndex(names)
  }, [adapter, endpointId, cacheScope, i18n])

  const listCapabilities = useMemo(() => {
    if (typeof resolveEndpointCapabilities === 'function') {
      return resolveEndpointCapabilities(adapter, info?.managementCapabilities)
    }
    const legacyPrivateGroups = adapterSupportsPrivateGroups(adapter)
    return {
      listFriends: legacyPrivateGroups,
      listGroups: legacyPrivateGroups,
      listChannels: adapterSupportsChannels(adapter),
    }
  }, [adapter, info?.managementCapabilities])
  const canListFriends = listCapabilities.listFriends
  const canListGroups = listCapabilities.listGroups
  const canListChannels = listCapabilities.listChannels

  const loadLists = useCallback(async () => {
    if (!adapter || !endpointId) return
    setListLoading(true)
    setListOutcome(null)
    const errors: string[] = []
    const causes: unknown[] = []
    const unsupported = new Set<ConversationSectionId>()
    const failed = (section: ConversationSectionId, label: string, e: unknown) => {
      if (listUnsupported(e)) { unsupported.add(section); return }
      errors.push(i18n.t(label, [(e as Error).message])); causes.push(e)
    }
    let nextFriends: FriendsEntry[] = []
    let nextGroups: GroupsEntry[] = []
    let nextRoster: { ids: ReadonlySet<string>; at: number } | null = null
    let nextChannels: ChannelsEntry[] = []
    let usedInboxFallback = false
    let inboxMergedCount = 0

    try {
      if (canListFriends) {
        try {
          const f = await requestConsole<{ friends: unknown[] }>({
            type: ENDPOINT_RPC.FRIENDS,
            adapter, endpointKey: endpointId,
          })
          nextFriends = normalizeList(f.friends ?? [], normalizeFriendRecord).filter(
            (x) => x.user_id !== '',
          )
        } catch (e) {
          failed('private', "好友列表：{0}", e)
        }
      }

      if (canListGroups) {
        try {
          const g = await requestConsole<{ groups: unknown[] }>({
            type: ENDPOINT_RPC.GROUPS,
            adapter, endpointKey: endpointId,
          })
          nextGroups = normalizeList(g.groups ?? [], normalizeGroupRecord).filter(
            (x) => x.group_id !== '',
          )
          // An empty list (an account still syncing answers one) proves nothing about a single group.
          if (nextGroups.length > 0) nextRoster = { ids: new Set(nextGroups.map((x) => String(x.group_id))), at: Date.now() }
        } catch (e) {
          failed('group', "群列表：{0}", e)
        }
      }

      if (canListChannels) {
        try {
          nextChannels = await fetchEndpointChannelCatalog(requestConsole, adapter, endpointId)
        } catch (e) {
          failed('channel', "频道列表：{0}", e)
        }
      }

      const rpcEmpty =
        nextFriends.length === 0 && nextGroups.length === 0 && nextChannels.length === 0

      const inboxChannels = await loadChannelsFromInbox()
      if (inboxChannels.length > 0) {
        const merged = mergeInboxSessions(nextFriends, nextGroups, nextChannels, inboxChannels)
        nextFriends = merged.friends
        nextGroups = merged.groups
        nextChannels = merged.channels
        inboxMergedCount = merged.mergedCount
        if (rpcEmpty && inboxMergedCount > 0) {
          usedInboxFallback = true
        }
      }

      if (!isInboxCacheScopeActive(cacheScope)) return
      setFriends(nextFriends)
      setGroups(nextGroups)
      setGroupRoster(nextRoster)
      setChannelList(nextChannels)
      setUnsupportedLists(unsupported)
      await refreshMetadata()

      if (!isInboxCacheScopeActive(cacheScope)) return
      const total = nextFriends.length + nextGroups.length + nextChannels.length
      setListOutcome({ total, errors, causes, historyOnly: usedInboxFallback })
    } catch (e) {
      if (!isInboxCacheScopeActive(cacheScope)) return
      setListOutcome({ total: 0, errors: [(e as Error).message], causes: [e], aborted: true })
    } finally {
      if (isInboxCacheScopeActive(cacheScope)) setListLoading(false)
    }
  }, [adapter, endpointId, canListFriends, canListGroups, canListChannels, loadChannelsFromInbox, refreshMetadata, cacheScope, i18n])

  const connected = info?.connected
  const listNotice = useMemo((): ConversationListNotice | null => listOutcome
    ? conversationListNotice(listOutcome.aborted
      ? { total: listOutcome.total, errors: listOutcome.errors, causes: listOutcome.causes }
      : { total: listOutcome.total, errors: listOutcome.errors, causes: listOutcome.causes, connected, historyOnly: listOutcome.historyOnly }, i18n.locale)
    : null, [listOutcome, connected, i18n.locale])

  useEffect(() => {
    void loadLists()
  }, [loadLists])

  const resolveDisplayName = useCallback(
    (channelType: ConversationChannelType, id: string, primaryName: string) => {
      const hint = nameIndex.get(conversationKey(channelType, id))
      return displayNameForConversation(channelType, id, primaryName, hint, i18n.locale)
    },
    [nameIndex, i18n],
  )

  const buildEntry = useCallback(
    (
      id: string,
      name: string,
      channelType: ConversationChannelType,
      parent?: ChannelParentRef,
      avatar?: string,
    ): ConversationEntry => {
      const key = conversationKey(channelType, id)
      const meta = metaIndex.get(key)
      const displayName = resolveDisplayName(channelType, id, name)
      return {
        id,
        name: displayName,
        channelType,
        ...(parent ? { parent } : {}),
        ...(avatar ? { avatar } : {}),
        lastMessagePreview: meta?.lastMessagePreview,
        lastMessageAt: meta?.lastMessageAt,
        unreadCount: unreadCountForConversation(adapter, endpointId, channelType, id, meta),
      }
    },
    // readVersion: 标为已读 changes the stored read time that unreadCountForConversation reads.
    [adapter, endpointId, metaIndex, resolveDisplayName, readVersion],
  )

  const channels = useMemo(() => {
    const list: ChannelEntry[] = []
    friends.forEach((f) => {
      const id = String(f.user_id)
      list.push({
        id,
        name: resolveDisplayName('private', id, f.nickname || f.remark || id),
        channelType: 'private',
        ...(f.avatar ? { avatar: f.avatar } : {}),
      })
    })
    groups.forEach((g) => {
      const id = String(g.group_id)
      list.push({
        id,
        name: resolveDisplayName('group', id, g.name),
        channelType: 'group',
        ...(g.avatar ? { avatar: g.avatar } : {}),
      })
    })
    channelList.forEach((c) => {
      list.push({
        id: c.id,
        name: resolveDisplayName('channel', c.id, c.name),
        channelType: 'channel',
        parent: c.parent,
        ...(c.avatar ? { avatar: c.avatar } : {}),
      })
    })
    return list
  }, [friends, groups, channelList, resolveDisplayName])

  const openKey = selection?.type === 'channel' ? conversationKey(selection.channelType, selection.id) : null
  const conversationSections = useMemo((): ConversationSection[] => {
    const q = listSearch.trim().toLowerCase()
    const filterEntry = (e: ConversationEntry) =>
      !q || e.name.toLowerCase().includes(q) || e.id.toLowerCase().includes(q)
    const sortEntries = (entries: ConversationEntry[]) => applyConversationPrefs(sortByRecent(entries), listPrefs, {
      keyOf: entry => conversationKey(entry.channelType, entry.id), searching: !!q, openKey,
    })

    const privateEntries = sortEntries(
      friends.map((f) =>
        buildEntry(
          String(f.user_id),
          f.nickname || f.remark || f.user_id,
          'private',
          undefined,
          f.avatar,
        ),
      ),
    ).filter(filterEntry)

    const groupEntries = sortEntries(
      groups.map((g) =>
        buildEntry(String(g.group_id), g.name, 'group', undefined, g.avatar),
      ),
    ).filter(filterEntry)

    const channelEntries = sortEntries(
      channelList.map((c) => buildEntry(c.id, c.name, 'channel', c.parent, c.avatar)),
    ).filter(filterEntry)

    const showPrivate = (canListFriends && !unsupportedLists.has('private')) || privateEntries.length > 0
    const showGroup = (canListGroups && !unsupportedLists.has('group')) || groupEntries.length > 0
    const showChannel = (canListChannels && !unsupportedLists.has('channel')) || channelEntries.length > 0

    const sections: ConversationSection[] = [
      {
        id: 'private',
        title: SECTION_TITLES.private,
        entries: privateEntries,
        emptyHint: sectionEmptyHint(adapter, 'private', i18n.locale, info?.managementCapabilities),
        hidden: !showPrivate,
      },
      {
        id: 'group',
        title: SECTION_TITLES.group,
        entries: groupEntries,
        emptyHint: sectionEmptyHint(adapter, 'group', i18n.locale, info?.managementCapabilities),
        hidden: !showGroup,
      },
      {
        id: 'channel',
        title: SECTION_TITLES.channel,
        entries: channelEntries,
        emptyHint: sectionEmptyHint(adapter, 'channel', i18n.locale, info?.managementCapabilities),
        hidden: !showChannel,
      },
    ]

    if (q) {
      return sections.filter((s) => !s.hidden && s.entries.length > 0)
    }
    return sections.filter((s) => !s.hidden)
  }, [adapter, info?.managementCapabilities, canListFriends, canListGroups, canListChannels, friends, groups, channelList, unsupportedLists, listSearch, buildEntry, i18n, listPrefs, openKey])

  // A conversation opened from the URL only knows its kind and id. Once the list knows the
  // channel's parent (guild / group) it is added, because sending and history need it.
  useEffect(() => {
    if (selection?.type !== 'channel' || selection.parent || selection.channelType !== 'channel') return
    const entry = channelList.find((item) => item.id === selection.id)
    if (entry?.parent) setSelection({ ...selection, parent: entry.parent })
  }, [selection, channelList])

  const filteredChannels = useMemo(() => {
    return conversationSections.flatMap((s) => s.entries)
  }, [conversationSections])

  const markConversationRead = useCallback(
    (channelType: ConversationChannelType, channelId: string, at?: number) => {
      const meta = metaIndex.get(conversationKey(channelType, channelId))
      const readAt = at ?? meta?.lastMessageAt ?? Date.now()
      setLastReadAt(adapter, endpointId, channelType, channelId, readAt)
    },
    [adapter, endpointId, metaIndex],
  )

  useEffect(() => {
    if (selection?.type === 'channel') {
      markConversationRead(selection.channelType, selection.id)
    }
  }, [selection, markConversationRead])

  // Right-click menu of a conversation row: 置顶, 标为已读, 从列表移除 (kept in this browser).
  // A removal is measured in platform time (the last known message), never the browser clock.
  const togglePinnedConversation = useCallback((entry: ConversationEntry) => {
    updateListPrefs(prefs => togglePinnedInPrefs(prefs, conversationKey(entry.channelType, entry.id)))
  }, [updateListPrefs])
  const removeConversationFromList = useCallback((entry: ConversationEntry) => {
    updateListPrefs(prefs => hideInPrefs(prefs, conversationKey(entry.channelType, entry.id), entry.lastMessageAt ?? 0))
  }, [updateListPrefs])
  const markEntryRead = useCallback((entry: ConversationEntry) => {
    markConversationRead(entry.channelType, entry.id)
    setReadVersion(value => value + 1)
  }, [markConversationRead])

  useEffect(() => {
    if (!adapter || !endpointId) return
    return subscribeEndpointPush((message) => {
      if (!isInboxCacheScopeActive(cacheScope)) return
      if (message.type !== SIDE_EVENT_PUSH.MESSAGE_RECEIVE) return
      const d: Record<string, unknown> = { ...message.data }
      const pushAdapter = String(d.adapter ?? '')
      const pushEndpointId = String(d.endpointKey ?? '')
      if (pushAdapter !== adapter || pushEndpointId !== endpointId) return

      const channelId = String(d.channelId ?? d.channel_id ?? '')
      const channelType = String(d.channelType ?? d.channel_type ?? 'private') as ConversationChannelType
      if (channelType !== 'private' && channelType !== 'group' && channelType !== 'channel') return

      const ts = Number(d.timestamp ?? Date.now())
      const preview = previewFromMessageContent(d.content, undefined, i18n.locale)

      const channelName = channelNameFromMessagePayload(d, channelType)
      if (channelName) {
        setNameIndex((prev) => {
          const next = new Map(prev)
          next.set(conversationKey(channelType, channelId), channelName)
          return next
        })
      }

      if (channelType === 'channel') {
        const entry = channelEntryFromPushPayload(d, channelId)
        if (entry) {
          setChannelList((prev) => {
            if (prev.some((c) => c.id === channelId)) return prev
            return [...prev, entry]
          })
        }
      }

      setMetaIndex((prev) => {
        const next = new Map(prev)
        ingestInboxRow(next, channelType, channelId, d.content, ts, undefined, d, i18n.locale)
        return next
      })

      const isActive =
        selection?.type === 'channel' &&
        selection.id === channelId &&
        selection.channelType === channelType

      if (isActive) {
        markConversationRead(channelType, channelId, ts)
      }
    })
  }, [adapter, endpointId, selection, markConversationRead, cacheScope])

  const toggleSection = useCallback((id: ConversationSectionId) => {
    setSectionCollapsed((prev) => ({ ...prev, [id]: !prev[id] }))
  }, [])

  const toggleSystemSection = useCallback(() => {
    setSystemSectionCollapsed((prev) => !prev)
  }, [])

  /** Deletes the open private chat's friend, or `target` (a row of the list, from its right-click menu). */
  const deleteFriend = useCallback(async (target?: { id: string; name: string }) => {
    const open = selection?.type === 'channel' && selection.channelType === 'private' ? selection : null
    const friend = target ?? open
    if (!friend) return false
    try {
      await requestConsole({
        type: ENDPOINT_RPC.DELETE_FRIEND,
        adapter, endpointKey: endpointId, userId: friend.id,
      })
      setFriends((prev) => prev.filter((f) => String(f.user_id) !== friend.id))
      if (open && open.id === friend.id) setSelection(null)
      await loadLists()
      success(i18n.t("已删除好友「{0}」", [friend.name]))
      return true
    } catch (e) {
      // The friend may already be gone (timeout, dropped connection, requestOutcome 'unknown'):
      // re-read the lists so the operator checks before deleting again.
      if (outcomeUnknown(statusFromError(e))) {
        warning(i18n.t("请求已发出但没有收到确认（{1}），已重新读取好友列表，请核对「{0}」是否还在后再操作。", [friend.name, (e as Error).message]), i18n.t("删除好友结果未确认"))
        await loadLists()
        return false
      }
      toastError((e as Error).message, i18n.t("删除好友失败"))
      return false
    }
  }, [selection, adapter, endpointId, loadLists, success, toastError, warning, i18n])

  const getChannelIcon = (channelType: string): ReactNode => {
    switch (channelType) {
      case 'private':
        return <User size={16} />
      case 'group':
        return <Users size={16} />
      case 'channel':
        return <Hash size={16} />
      default:
        return <MessageSquare size={16} />
    }
  }

  const removeFriend = useCallback((userId: string) => {
    setFriends((prev) => prev.filter((f) => String(f.user_id) !== userId))
  }, [])

  return {
    friends,
    groups,
    channelList,
    listLoading,
    listNotice,
    selection,
    setSelection,
    listSearch,
    setListSearch,
    channels,
    filteredChannels,
    conversationSections,
    sectionCollapsed,
    systemSectionCollapsed,
    toggleSection,
    toggleSystemSection,
    markConversationRead,
    loadLists,
    deleteFriend,
    togglePinnedConversation,
    removeConversationFromList,
    markEntryRead,
    getChannelIcon,
    setFriends,
    setGroups,
    groupRoster,
    setChannelList,
    removeFriend,
  }
}
