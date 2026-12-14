import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Bot,
  Check,
  ChevronRight,
  GitBranch,
  Hash,
  History,
  Loader2,
  MessagesSquare,
  Search,
  User,
  Users,
} from 'lucide-react'
import {
  Button,
  cn,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@zhin.js/console-ui'
import { useI18n } from '../i18n'
import {
  buildSessionKey,
  isLikelySessionKey,
  parseImSessionKey,
  SESSION_SCOPE_LABELS,
  type ImSessionScope,
} from '../utils/agent-session'
import { ENDPOINT_RPC } from '../contracts/zhin-console'
import { requestConsole } from '../utils/console-rpc'
import { relativeSince, sessionPickerSections, type RecentSession } from '../pages/agent-session-recent.mjs'
import { sessionLabelParts } from '../utils/session-label.mjs'
import { StatusState } from './StatusState'

interface AgentSessionPickerProps {
  value: string
  history: string[]
  /** Sessions the Host recorded Agent activity for; null while unknown or unavailable. */
  recent?: RecentSession[] | null
  /**
   * When the 「最近会话」 read began while it has not answered; null once it answered (or when nothing
   * is read). Until then the picker says it is reading, never 「还没有最近对话」.
   */
  recentLoadingSince?: number | null
  /** The 「最近会话」 read failed or is unavailable (the page says so): no 「还没有最近对话」. */
  recentUnread?: boolean
  loading?: boolean
  actionLabel?: string
  onChange: (value: string) => void
  onLoad: (value: string) => void
}

interface EndpointOption {
  adapter: string
  accountId: string
  label: string
  connected: boolean
}

interface SceneOption {
  scope: ImSessionScope
  sceneId: string
  name: string
  sessionKey: string
  turns?: number
  lastAt?: number
  fromHistory?: boolean
}

const SCOPE_ORDER: Record<ImSessionScope, number> = {
  group: 0,
  channel: 1,
  private: 2,
}

function parseEndpointOptions(raw: unknown): EndpointOption[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { endpoints?: unknown[] }).endpoints)
      ? (raw as { endpoints: unknown[] }).endpoints
      : []
  const seen = new Set<string>()
  const result: EndpointOption[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const adapter = typeof rec.adapter === 'string' ? rec.adapter.trim() : ''
    const accountId = String(rec.name ?? rec.id ?? '').trim()
    if (!adapter || !accountId) continue
    const key = `${adapter}:${accountId}`
    if (seen.has(key)) continue
    seen.add(key)
    const nickname = typeof rec.nickname === 'string' && rec.nickname.trim() ? rec.nickname.trim() : ''
    result.push({
      adapter,
      accountId,
      label: nickname || accountId,
      connected: rec.connected === true || rec.status === 'online',
    })
  }
  return result
}

function parseSceneCandidates(
  raw: unknown,
  scope: ImSessionScope,
): Array<{ scope: ImSessionScope; sceneId: string; name: string }> {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(obj?.groups)
      ? obj.groups
      : Array.isArray(obj?.friends)
        ? obj.friends
        : Array.isArray(obj?.channels)
          ? obj.channels
          : Array.isArray(obj?.items)
            ? obj.items
            : []
  const seen = new Set<string>()
  const result: Array<{ scope: ImSessionScope; sceneId: string; name: string }> = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const rawId =
      rec.group_id ??
      rec.groupId ??
      rec.user_id ??
      rec.userId ??
      rec.channel_id ??
      rec.channelId ??
      rec.id
    const sceneId = rawId != null ? String(rawId).trim() : ''
    if (!sceneId || sceneId === '0' || seen.has(sceneId)) continue
    seen.add(sceneId)
    const nameCandidates = [
      rec.remark,
      rec.group_name,
      rec.groupName,
      rec.nickname,
      rec.name,
      rec.title,
    ]
    const name =
      nameCandidates.find((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)?.trim() ??
      sceneId
    result.push({ scope, sceneId, name })
  }
  return result
}

function resolveManualSessionKey(
  manualInput: string,
  adapter: string,
  accountId: string,
): string | null {
  const trimmed = manualInput.trim()
  if (!trimmed) return null
  if (isLikelySessionKey(trimmed)) return trimmed
  const match = /^(private|group|channel):(.+)$/.exec(trimmed)
  if (!match) return null
  const scope = match[1] as ImSessionScope
  const sceneId = match[2].trim()
  if (!sceneId || !adapter || !accountId) return null
  return buildSessionKey(adapter, accountId, scope, sceneId)
}

function ScopeIcon({ scope }: { scope: ImSessionScope }) {
  if (scope === 'group') return <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
  if (scope === 'channel') return <Hash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
  return <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
}

function SessionIdentity({ sessionKey, activity }: { sessionKey: string; activity?: RecentSession }) {
  const i18n = useI18n()
  const parsed = parseImSessionKey(sessionKey)
  const meta = activity ? <>{i18n.t("{0} 轮", [activity.turns])} · {relativeSince(activity.lastAt, Date.now(), i18n.locale)}</> : null
  if (!parsed) {
    // Hashed keys (`personal-session:v1:<sha>`) name no conversation: the shared label from what the
    // Host sent (else 「私聊会话 #前 8 位」); the full key stays in the candidate's tooltip. A group's
    // shared and personal sessions share the name, so 「群聊 / 个人会话」 leads the second line, where
    // the narrow list does not cut it off.
    const { name, kind } = sessionLabelParts({ ...activity, sessionKey }, i18n.locale)
    return (
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-sm font-semibold">{name}</span>
        {kind || meta ? <span className="mt-1 block truncate text-xs text-muted-foreground">{kind}{kind && meta ? ' · ' : null}{meta}</span> : null}
      </span>
    )
  }

  return (
    <span className="min-w-0 flex-1 text-left">
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate text-sm font-semibold" title={parsed.sceneId}>{activity?.sceneLabel || parsed.sceneId}</span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {i18n.t(SESSION_SCOPE_LABELS[parsed.scope])}
        </span>
      </span>
      <span className="mt-1 block truncate text-xs text-muted-foreground">
        {parsed.platform} · {parsed.endpointId}
        {meta ? <> · {meta}</> : null}
      </span>
    </span>
  )
}

interface SessionCascadeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentValue: string
  history: string[]
  recent?: RecentSession[] | null
  onSelectSession: (sessionKey: string) => void
}

function SessionCascadeDialog({
  open,
  onOpenChange,
  currentValue,
  history,
  recent,
  onSelectSession,
}: SessionCascadeDialogProps) {
  const i18n = useI18n()
  const [endpoints, setEndpoints] = useState<EndpointOption[]>([])
  const [endpointsLoading, setEndpointsLoading] = useState(false)
  const [endpointsError, setEndpointsError] = useState<string | null>(null)

  const [selectedAdapter, setSelectedAdapter] = useState('')
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [selectedSessionKey, setSelectedSessionKey] = useState('')

  const [rpcScenes, setRpcScenes] = useState<Array<{ scope: ImSessionScope; sceneId: string; name: string }>>([])
  const [scenesLoading, setScenesLoading] = useState(false)
  const [sceneSearch, setSceneSearch] = useState('')
  const [manualInput, setManualInput] = useState('')

  const sceneReqSeq = useRef(0)

  const activityByKey = useMemo(
    () => new Map((recent ?? []).map((row) => [row.sessionKey, row])),
    [recent],
  )

  // Merge RPC endpoints with any historical adapter/account pairs so offline history stays reachable
  const allEndpoints = useMemo(() => {
    const merged = [...endpoints]
    const seen = new Set(merged.map((ep) => `${ep.adapter}:${ep.accountId}`))
    for (const key of [...(recent ?? []).map((r) => r.sessionKey), ...history]) {
      const parsed = parseImSessionKey(key)
      if (!parsed) continue
      const pairKey = `${parsed.platform}:${parsed.endpointId}`
      if (seen.has(pairKey)) continue
      seen.add(pairKey)
      merged.push({
        adapter: parsed.platform,
        accountId: parsed.endpointId,
        label: parsed.endpointId,
        connected: false,
      })
    }
    return merged
  }, [endpoints, recent, history])

  const adapters = useMemo(() => {
    const map = new Map<string, { adapter: string; count: number; onlineCount: number }>()
    for (const ep of allEndpoints) {
      const existing = map.get(ep.adapter)
      if (existing) {
        existing.count += 1
        if (ep.connected) existing.onlineCount += 1
      } else {
        map.set(ep.adapter, {
          adapter: ep.adapter,
          count: 1,
          onlineCount: ep.connected ? 1 : 0,
        })
      }
    }
    return Array.from(map.values()).sort((a, b) => a.adapter.localeCompare(b.adapter))
  }, [allEndpoints])

  const filteredAccounts = useMemo(
    () => allEndpoints.filter((ep) => ep.adapter === selectedAdapter),
    [allEndpoints, selectedAdapter],
  )

  // Fetch endpoints when dialog opens
  useEffect(() => {
    if (!open) return
    let active = true
    const parsed = parseImSessionKey(currentValue)
    setSelectedAdapter(parsed?.platform ?? '')
    setSelectedAccountId(parsed?.endpointId ?? '')
    setSelectedSessionKey(parsed ? currentValue : '')
    setSceneSearch('')
    setManualInput('')
    setEndpointsLoading(true)
    setEndpointsError(null)

    void requestConsole<{ endpoints?: unknown[] }>({ type: ENDPOINT_RPC.LIST })
      .then((res) => {
        if (!active) return
        setEndpoints(parseEndpointOptions(res))
      })
      .catch(() => {
        if (!active) return
        setEndpoints([])
        setEndpointsError(i18n.t("无法获取适配器与账号列表，可直接在下方手动输入会话 ID。"))
      })
      .finally(() => {
        if (active) setEndpointsLoading(false)
      })

    return () => {
      active = false
    }
  }, [open, currentValue, i18n])

  // Auto-select adapter if only one exists
  useEffect(() => {
    if (!open || endpointsLoading) return
    if (!selectedAdapter && adapters.length === 1) {
      setSelectedAdapter(adapters[0].adapter)
    }
  }, [open, endpointsLoading, selectedAdapter, adapters])

  // Auto-select account if only one exists under the chosen adapter
  useEffect(() => {
    if (!open || !selectedAdapter) return
    const exists = filteredAccounts.some((ep) => ep.accountId === selectedAccountId)
    if (exists) return
    if (filteredAccounts.length === 1) {
      setSelectedAccountId(filteredAccounts[0].accountId)
    } else if (selectedAccountId) {
      setSelectedAccountId('')
    }
  }, [open, selectedAdapter, filteredAccounts, selectedAccountId])

  // Level 3: parallel fetch GROUPS, FRIENDS, CHANNELS for selected adapter + account
  useEffect(() => {
    if (!open || !selectedAdapter || !selectedAccountId) {
      setRpcScenes([])
      setScenesLoading(false)
      return
    }
    const seq = ++sceneReqSeq.current
    setScenesLoading(true)
    setRpcScenes([])

    void Promise.allSettled([
      requestConsole<unknown>({
        type: ENDPOINT_RPC.GROUPS,
        adapter: selectedAdapter,
        endpointKey: selectedAccountId,
      }),
      requestConsole<unknown>({
        type: ENDPOINT_RPC.FRIENDS,
        adapter: selectedAdapter,
        endpointKey: selectedAccountId,
      }),
      requestConsole<unknown>({
        type: ENDPOINT_RPC.CHANNELS,
        adapter: selectedAdapter,
        endpointKey: selectedAccountId,
      }),
    ])
      .then(([groupsRes, friendsRes, channelsRes]) => {
        if (seq !== sceneReqSeq.current) return
        const collected: Array<{ scope: ImSessionScope; sceneId: string; name: string }> = []
        if (groupsRes.status === 'fulfilled') {
          collected.push(...parseSceneCandidates(groupsRes.value, 'group'))
        }
        if (friendsRes.status === 'fulfilled') {
          collected.push(...parseSceneCandidates(friendsRes.value, 'private'))
        }
        if (channelsRes.status === 'fulfilled') {
          collected.push(...parseSceneCandidates(channelsRes.value, 'channel'))
        }
        setRpcScenes(collected)
      })
      .finally(() => {
        if (seq === sceneReqSeq.current) setScenesLoading(false)
      })
  }, [open, selectedAdapter, selectedAccountId])

  // Merge RPC scenes + historical sessions for the selected adapter + account
  const mergedScenes = useMemo<SceneOption[]>(() => {
    if (!selectedAdapter || !selectedAccountId) return []
    const byComposite = new Map<string, SceneOption>()

    for (const item of rpcScenes) {
      const key = buildSessionKey(selectedAdapter, selectedAccountId, item.scope, item.sceneId)
      const activity = activityByKey.get(key)
      byComposite.set(`${item.scope}:${item.sceneId}`, {
        scope: item.scope,
        sceneId: item.sceneId,
        name: item.name,
        sessionKey: key,
        turns: activity?.turns,
        lastAt: activity?.lastAt,
      })
    }

    for (const key of [...(recent ?? []).map((r) => r.sessionKey), ...history]) {
      const parsed = parseImSessionKey(key)
      if (!parsed || parsed.platform !== selectedAdapter || parsed.endpointId !== selectedAccountId) {
        continue
      }
      const composite = `${parsed.scope}:${parsed.sceneId}`
      const activity = activityByKey.get(key)
      const existing = byComposite.get(composite)
      if (existing) {
        if (activity) {
          existing.turns = activity.turns
          existing.lastAt = activity.lastAt
        }
      } else {
        byComposite.set(composite, {
          scope: parsed.scope,
          sceneId: parsed.sceneId,
          name: parsed.sceneId,
          sessionKey: key,
          turns: activity?.turns,
          lastAt: activity?.lastAt,
          fromHistory: true,
        })
      }
    }

    return Array.from(byComposite.values()).sort((a, b) => {
      if (a.lastAt && b.lastAt) return b.lastAt - a.lastAt
      if (a.lastAt) return -1
      if (b.lastAt) return 1
      return SCOPE_ORDER[a.scope] - SCOPE_ORDER[b.scope] || a.name.localeCompare(b.name)
    })
  }, [selectedAdapter, selectedAccountId, rpcScenes, recent, history, activityByKey])

  const filteredScenes = useMemo(() => {
    const query = sceneSearch.trim().toLocaleLowerCase()
    if (!query) return mergedScenes
    return mergedScenes.filter((item) => {
      const scopeLabel = i18n.t(SESSION_SCOPE_LABELS[item.scope]).toLocaleLowerCase()
      return (
        item.name.toLocaleLowerCase().includes(query) ||
        item.sceneId.toLocaleLowerCase().includes(query) ||
        `${item.scope}:${item.sceneId}`.toLocaleLowerCase().includes(query) ||
        scopeLabel.includes(query)
      )
    })
  }, [mergedScenes, sceneSearch, i18n])

  const manualResolvedKey = resolveManualSessionKey(manualInput, selectedAdapter, selectedAccountId)
  const manualInvalid = Boolean(manualInput.trim()) && !manualResolvedKey
  const confirmSessionKey = manualResolvedKey ?? (isLikelySessionKey(selectedSessionKey) ? selectedSessionKey : null)

  const handleSelectAdapter = (adapter: string) => {
    setSelectedAdapter(adapter)
    setSceneSearch('')
    setManualInput('')
    setSelectedSessionKey('')
  }

  const handleSelectAccount = (accountId: string) => {
    setSelectedAccountId(accountId)
    setSceneSearch('')
    setManualInput('')
    setSelectedSessionKey('')
  }

  const handleConfirm = () => {
    if (!confirmSessionKey) return
    onSelectSession(confirmSessionKey)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] w-[calc(100%-2rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-border/60 px-6 py-4">
          <DialogTitle>{i18n.t("选择聊天会话")}</DialogTitle>
          <DialogDescription>
            {i18n.t("按适配器、账号与会话三级筛选，或手动输入会话 ID。")}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4">
          {endpointsError ? (
            <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              {endpointsError}
            </p>
          ) : null}

          {/* Step 1: Adapter */}
          <section className="space-y-2" aria-labelledby="cascade-step-adapter">
            <div className="flex items-center justify-between gap-2">
              <h3 id="cascade-step-adapter" className="text-xs font-semibold tracking-wide text-muted-foreground">
                {i18n.t("1. 选择适配器")}
              </h3>
              {adapters.length > 0 ? (
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {i18n.t("{0} 个适配器", [adapters.length])}
                </span>
              ) : null}
            </div>

            {endpointsLoading ? (
              <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/30 px-3.5 py-3 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>{i18n.t("正在加载适配器…")}</span>
              </div>
            ) : adapters.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {adapters.map((item) => {
                  const active = selectedAdapter === item.adapter
                  return (
                    <button
                      key={item.adapter}
                      type="button"
                      onClick={() => handleSelectAdapter(item.adapter)}
                      aria-pressed={active}
                      className={cn(
                        'inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
                        active
                          ? 'border-primary bg-primary/[0.08] font-medium text-foreground'
                          : 'border-border/70 bg-background/60 text-muted-foreground hover:border-foreground/25 hover:text-foreground',
                      )}
                    >
                      <span className="font-mono text-[12px] font-medium text-foreground">{item.adapter}</span>
                      <span className="rounded-full bg-foreground/[0.06] px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground dark:bg-white/[0.08]">
                        {i18n.t("{0} 个账号", [item.count])}
                      </span>
                    </button>
                  )
                })}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-border/70 px-3.5 py-3 text-xs text-muted-foreground">
                {i18n.t("暂无可用适配器，可在下方直接输入完整会话标识。")}
              </p>
            )}
          </section>

          {/* Step 2: Account */}
          <section className="space-y-2" aria-labelledby="cascade-step-account">
            <div className="flex items-center justify-between gap-2">
              <h3 id="cascade-step-account" className="text-xs font-semibold tracking-wide text-muted-foreground">
                {i18n.t("2. 选择账号")}
              </h3>
              {selectedAdapter && filteredAccounts.length > 0 ? (
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {i18n.t("{0} 个账号", [filteredAccounts.length])}
                </span>
              ) : null}
            </div>

            {!selectedAdapter ? (
              <p className="rounded-xl border border-dashed border-border/70 px-3.5 py-3 text-xs text-muted-foreground">
                {i18n.t("请先选择一个适配器。")}
              </p>
            ) : filteredAccounts.length > 0 ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {filteredAccounts.map((ep) => {
                  const active = selectedAccountId === ep.accountId
                  return (
                    <button
                      key={`${ep.adapter}:${ep.accountId}`}
                      type="button"
                      onClick={() => handleSelectAccount(ep.accountId)}
                      aria-pressed={active}
                      className={cn(
                        'flex min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
                        active
                          ? 'border-primary bg-primary/[0.08] text-foreground'
                          : 'border-border/70 bg-background/60 text-foreground hover:border-foreground/25',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'h-2 w-2 shrink-0 rounded-full',
                          ep.connected ? 'bg-emerald-500' : 'bg-muted-foreground/45',
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium">{ep.label}</span>
                        {ep.label !== ep.accountId ? (
                          <span className="block truncate font-mono text-[11px] text-muted-foreground">
                            {ep.accountId}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {ep.connected ? i18n.t("在线") : i18n.t("离线")}
                      </span>
                    </button>
                  )
                })}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-border/70 px-3.5 py-3 text-xs text-muted-foreground">
                {i18n.t("该适配器下暂无账号。")}
              </p>
            )}
          </section>

          {/* Step 3: Session */}
          <section className="space-y-2.5" aria-labelledby="cascade-step-session">
            <div className="flex items-center justify-between gap-2">
              <h3 id="cascade-step-session" className="text-xs font-semibold tracking-wide text-muted-foreground">
                {i18n.t("3. 选择会话")}
              </h3>
              {selectedAccountId && !scenesLoading ? (
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {i18n.t("{0} 条会话", [filteredScenes.length])}
                </span>
              ) : null}
            </div>

            {!selectedAccountId ? (
              <p className="rounded-xl border border-dashed border-border/70 px-3.5 py-3 text-xs text-muted-foreground">
                {i18n.t("请先选择一个账号以加载群组、好友与频道列表。")}
              </p>
            ) : (
              <div className="space-y-2.5">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    value={sceneSearch}
                    onChange={(event) => setSceneSearch(event.target.value)}
                    placeholder={i18n.t("搜索群组、好友、频道名称或 ID…")}
                    aria-label={i18n.t("搜索会话")}
                    className="h-9 pl-8 text-xs"
                  />
                </div>

                {scenesLoading ? (
                  <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/30 px-3.5 py-4 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>{i18n.t("正在加载会话列表…")}</span>
                  </div>
                ) : filteredScenes.length > 0 ? (
                  <div
                    className="max-h-56 divide-y divide-border/50 overflow-y-auto rounded-xl border border-border/70 bg-background/50"
                    role="listbox"
                    aria-label={i18n.t("可用会话列表")}
                  >
                    {filteredScenes.map((item) => {
                      const active = selectedSessionKey === item.sessionKey && !manualInput.trim()
                      return (
                        <button
                          key={item.sessionKey}
                          type="button"
                          role="option"
                          aria-selected={active}
                          onClick={() => onSelectSession(item.sessionKey)}
                          className={cn(
                            'flex w-full min-w-0 items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/50',
                            active && 'bg-primary/[0.08]',
                          )}
                        >
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.05] text-muted-foreground dark:bg-white/[0.07]">
                            <ScopeIcon scope={item.scope} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate text-xs font-medium text-foreground">
                                {item.name}
                              </span>
                              <span className="shrink-0 rounded-md border border-border/70 px-1.5 py-0.5 text-[10px] leading-none text-muted-foreground">
                                {i18n.t(SESSION_SCOPE_LABELS[item.scope])}
                              </span>
                              {item.fromHistory ? (
                                <span className="shrink-0 rounded-md bg-foreground/[0.06] px-1.5 py-0.5 text-[10px] leading-none text-muted-foreground dark:bg-white/[0.08]">
                                  {i18n.t("历史会话")}
                                </span>
                              ) : null}
                            </span>
                            <span className="mt-0.5 block truncate font-mono text-[11px] text-muted-foreground">
                              {item.sceneId}
                              {item.turns ? (
                                <> · {i18n.t("{0} 轮", [item.turns])}</>
                              ) : null}
                            </span>
                          </span>
                          {active ? (
                            <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" aria-hidden="true" />
                          )}
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-border/70 px-3.5 py-3 text-xs text-muted-foreground">
                    {sceneSearch.trim()
                      ? i18n.t("没有匹配的会话，可尝试更换关键词或在下方手动输入。")
                      : i18n.t("未获取到群组、好友或频道列表，可在下方手动输入会话 ID。")}
                  </p>
                )}
              </div>
            )}

            {/* Manual session ID fallback */}
            <div className="space-y-1.5 rounded-xl border border-border/60 bg-muted/25 p-3">
              <label htmlFor="cascade-manual-session" className="block text-xs font-medium text-foreground">
                {i18n.t("手动输入会话 ID")}
              </label>
              <Input
                id="cascade-manual-session"
                value={manualInput}
                onChange={(event) => setManualInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && confirmSessionKey) {
                    event.preventDefault()
                    handleConfirm()
                  }
                }}
                placeholder={i18n.t("例如 group:123 或 private:456")}
                aria-invalid={manualInvalid}
                className="h-8 font-mono text-xs"
              />
              {manualInvalid ? (
                <p className="text-[11px] text-destructive">
                  {selectedAdapter && selectedAccountId
                    ? i18n.t("请输入 private:ID、group:ID、channel:ID，或完整会话标识。")
                    : i18n.t("请先选择适配器与账号，或输入完整标识：平台:账号:private|group|channel:会话。")}
                </p>
              ) : manualResolvedKey ? (
                <p className="truncate font-mono text-[11px] text-muted-foreground">
                  {i18n.t("目标会话：{0}", [manualResolvedKey])}
                </p>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  {i18n.t("支持 group:群号、private:用户ID、channel:频道ID，也支持完整 4 段会话标识。")}
                </p>
              )}
            </div>
          </section>
        </div>

        <DialogFooter className="shrink-0 border-t border-border/60 px-6 py-3.5">
          <DialogClose asChild>
            <Button type="button" variant="outline" size="sm">
              {i18n.t("取消")}
            </Button>
          </DialogClose>
          <Button
            type="button"
            size="sm"
            disabled={!confirmSessionKey}
            onClick={handleConfirm}
          >
            {i18n.t("确定")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function AgentSessionPicker({
  value,
  history,
  recent,
  recentLoadingSince,
  recentUnread,
  loading,
  actionLabel,
  onChange,
  onLoad,
}: AgentSessionPickerProps) {
  const i18n = useI18n()
  const navigate = useNavigate()
  const location = useLocation()
  const [pickerOpen, setPickerOpen] = useState(false)

  const valid = isLikelySessionKey(value)
  const invalid = Boolean(value.trim()) && !valid
  const activity = new Map((recent ?? []).map((row) => [row.sessionKey, row]))
  const candidates = Array.from(
    new Set([value, ...(recent ?? []).map((row) => row.sessionKey), ...history].filter(isLikelySessionKey)),
  ).slice(0, 9)

  const handleSelectFromDialog = (targetKey: string) => {
    setPickerOpen(false)
    onChange(targetKey)
    onLoad(targetKey)
    if (location.pathname !== '/agent/sessions') {
      navigate(`/agent/sessions?sessionKey=${encodeURIComponent(targetKey)}`)
    }
  }
  const recentPending = recentLoadingSince !== null && recentLoadingSince !== undefined
  const sections = sessionPickerSections(candidates.length, recentPending, recentUnread)

  return (
    <section className="console-agent-session-picker" aria-labelledby="session-picker-title">
      <div className="console-panel-heading mb-3">
        <div>
          <h2 id="session-picker-title">{i18n.t("选择对话")}</h2>
        </div>
        <Button variant="ghost" size="sm" type="button" onClick={() => setPickerOpen(true)}>
          <MessagesSquare />
          {i18n.t("浏览渠道会话")}
        </Button>
      </div>

      {sections.loading ? (
        <StatusState
          key={recentLoadingSince}
          kind="loading"
          compact
          className="mb-3"
          title={i18n.t('正在读取最近会话…')}
          since={recentLoadingSince ?? undefined}
        />
      ) : null}

      {sections.list ? (
        <div className="console-session-candidates">
          {candidates.map((key) => {
            const active = value === key
            return (
              <button
                key={key}
                type="button"
                className={cn('console-session-candidate', active && 'is-active')}
                aria-current={active ? 'true' : undefined}
                onClick={() => {
                  onChange(key)
                  onLoad(key)
                }}
                title={key}
              >
                <span className="console-session-candidate-icon">
                  {active ? <GitBranch /> : <History />}
                </span>
                <SessionIdentity sessionKey={key} activity={activity.get(key)} />
                {loading && active ? <Loader2 className="animate-spin" /> : <ChevronRight />}
              </button>
            )
          })}
        </div>
      ) : sections.empty ? (
        <div className="console-session-picker-empty">
          <span><Bot /></span>
          <div>
            <h3>{i18n.t("还没有最近对话")}</h3>
            <p>{i18n.t("按适配器与账号选择联系人、群组或频道。")}</p>
          </div>
          <Button size="sm" type="button" onClick={() => setPickerOpen(true)}>
            {i18n.t("选择会话")}
          </Button>
        </div>
      ) : null}

      <details className="console-session-advanced">
        <summary>{i18n.t("输入会话标识")}</summary>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Input
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && valid && !loading && onLoad(value)}
            aria-label={i18n.t("会话标识")}
            aria-invalid={invalid}
            aria-describedby={invalid ? 'session-key-error' : undefined}
            placeholder="platform:endpoint:scope:scene"
            className="font-mono text-xs"
            list="agent-session-picker-history"
          />
          <datalist id="agent-session-picker-history">
            {history.map((key) => <option key={key} value={key} />)}
          </datalist>
          <Button onClick={() => onLoad(value)} disabled={loading || !valid}>
            {loading ? <Loader2 className="animate-spin" /> : <GitBranch />}
            {actionLabel ?? i18n.t('打开会话')}
          </Button>
        </div>
        {invalid ? <p id="session-key-error" className="mt-2 text-xs text-destructive">{i18n.t("请输入完整标识：平台:账号:private|group|channel:会话。")}</p> : null}
      </details>

      <SessionCascadeDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        currentValue={value}
        history={history}
        recent={recent}
        onSelectSession={handleSelectFromDialog}
      />
    </section>
  )
}
