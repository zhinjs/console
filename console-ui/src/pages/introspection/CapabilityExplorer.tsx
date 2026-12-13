import { translate } from '../../i18n/locale.mjs'
import { useI18n } from '../../i18n'
import { masonryLayout } from './masonry-layout.mjs'
import { permissionLinkFor } from '../permission-link-model.mjs'
import { GalleryPreview } from './GalleryPreview'
import { JsonViewer } from './JsonViewer'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Boxes,
  Check,
  CheckCircle2,
  CircleDot,
  Copy,
  FileCode2,
  GitBranch,
  Loader2,
  MessageSquare,
  Network,
  Play,
  PlugZap,
  RefreshCw,
  Server,
  Settings,
  ShieldCheck,
  ScrollText,
  Terminal,
  Unplug,
  Wrench,
} from 'lucide-react'
import { Badge, Button, cn, Dialog, DialogContent, DialogTitle, InlineCode, Input, ListItemButton, SelectField, Sheet, SheetClose, SheetContent, SheetTitle } from '@zhin.js/console-ui'
import { ENDPOINT_RPC } from '../../contracts/zhin-console'
import { requestConsole } from '../../utils/console-rpc'
import { useInboxCacheScope } from '../../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../../utils/inbox-cache'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { CAPABILITY_DETAIL_SHEET_QUERY, capabilityCountSummary, capabilityOwner } from './capability-layout-model.mjs'
import { capabilityEmptyState } from './empty-state.mjs'
import { readPreviewEndpoints, type PreviewEndpoint } from './target-preview.mjs'
import { mcpRowState } from './mcp-status-model.mjs'
import { McpServerDetail } from './McpServerDetail'
import type { CapabilityItem, CapabilityRowMap, IntrospectionTab } from './capability-model'
import './component-gallery.css'
import { conversationHref, endpointHref } from '../../console-routes.mjs'
import { CONVERSATION_KINDS, type ConversationKind } from '../features/feature-model.mjs'

interface CapabilityExplorerProps<K extends IntrospectionTab> {
  kind: K
  items: CapabilityRowMap[K][]
  readOnly: boolean
  filter?: string
  total?: number
  /** Host counts per owning plugin (console#64); with them the plugin pills filter on the Host. */
  owners?: ReadonlyArray<{ owner: string; count: number }>
  plugin?: string
  onPluginChange?(plugin: string): void
  onClearFilter?(): void
}

const KIND_ICONS: Record<IntrospectionTab, typeof Terminal> = {
  commands: Terminal,
  middlewares: GitBranch,
  components: Boxes,
  endpoints: Bot,
  bindings: Network,
  tools: Wrench,
  'prompt-sections': ScrollText,
  mcp: Server,
}

/** Header copy for each tab, translated through `t` so every string reaches the i18n catalog. */
function kindCopy(t: (message: string) => string): Record<IntrospectionTab, { eyebrow: string; title: string; description: string }> {
  return {
    commands: { eyebrow: t('命令路由'), title: t('命令目录'), description: t('按用户入口理解命令路由、参数契约与权限边界。') },
    middlewares: { eyebrow: t('运行时管线'), title: t('执行管线'), description: t('按照 Phase 与 Order 查看请求穿过 Runtime 的真实顺序。') },
    components: { eyebrow: t('组件'), title: t('组件画廊'), description: t('查看组件并预览效果。') },
    endpoints: { eyebrow: t('适配器运行时'), title: t('Endpoint 状态'), description: t('从适配器视角检查当前连接与运行状态。') },
    bindings: { eyebrow: t('Agent 拓扑'), title: t('Agent 关系'), description: t('理解 Agent、模型 Provider、MCP Server 与 Agent File 的组合。') },
    tools: { eyebrow: t('工具注册表'), title: t('工具目录'), description: t('检查 Agent 可发现的工具、职责说明与注册来源。') },
    'prompt-sections': { eyebrow: t('提示词治理'), title: t('提示词片段'), description: t('查看提示词片段的来源与适用范围。') },
    mcp: { eyebrow: t('MCP 连接'), title: t('MCP 服务'), description: t('观察外部能力服务的连接健康度与工具供给。') },
  }
}

function text(value: unknown, fallback = '—'): string {
  if (typeof value === 'string' && value.trim()) return value
  if (typeof value === 'number') return String(value)
  return fallback
}

function list(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((entry) => typeof entry === 'string' ? entry : JSON.stringify(entry))
}

/** Plugin pill / inspector name: a source path is shown as its package (the path goes to a tooltip). */
function itemOwner(item: CapabilityItem): string {
  return capabilityOwner(item as Record<string, unknown>).name
}

function extractCommandTrigger(item: CapabilityItem, stripParams = false): string {
  const usageList = Array.isArray(item.usage) ? item.usage : []
  const firstUsage = typeof usageList[0] === 'string' && usageList[0].trim() ? usageList[0].trim() : ''
  const raw = firstUsage || (typeof item.pattern === 'string' && item.pattern.trim() ? item.pattern.trim() : text(item.name, ''))
  if (!stripParams) return raw
  const cleaned = raw.replace(/\s+[<\[].*$/, '').trim()
  return cleaned || raw
}

function identity(item: CapabilityItem, index: number): string {
  return `${text(item.name, text(item.pattern, 'item'))}:${text(item.owner, text(item.plugin, 'runtime'))}:${index}`
}

function itemTitle(kind: IntrospectionTab, item: CapabilityItem, locale: 'zh-CN' | 'en' = 'zh-CN'): string {
  if (kind === 'commands') return text(item.pattern, translate(locale, "未命名命令"))
  return text(item.name, translate(locale, "未命名能力"))
}

export function CapabilityExplorer<K extends IntrospectionTab>({ kind, items, readOnly, filter, total, owners, plugin = '', onPluginChange, onClearFilter }: CapabilityExplorerProps<K>) {
  const i18n = useI18n()
  const [detailsOpen, setDetailsOpen] = useState(false)
  // Narrow workspaces stack the inspector under the whole list; there the detail opens as a sheet.
  const narrow = useMediaQuery(CAPABILITY_DETAIL_SHEET_QUERY)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [ownerFilter, setOwnerFilter] = useState<string>('')
  const indexedItems = useMemo(() => items.map((item, index) => ({ kind, item, id: identity(item, index) })), [items, kind])

  // Host-backed pills: whole-list counts and a Host-side filter; otherwise counted on this page.
  const serverOwners = owners && owners.length > 0 && onPluginChange ? owners : null
  const [allTotal, setAllTotal] = useState<number | undefined>(undefined)
  useEffect(() => { if (!plugin) setAllTotal(total) }, [plugin, total])
  const localOwnerGroups = useMemo(() => {
    const counts = new Map<string, { count: number; path?: string }>()
    for (const { item } of indexedItems) {
      const { name: owner, path } = capabilityOwner(item as Record<string, unknown>)
      if (!owner) continue
      const entry = counts.get(owner)
      counts.set(owner, { count: (entry?.count ?? 0) + 1, path: entry?.path ?? path })
    }
    return [...counts.entries()].map(([owner, { count, path }]) => ({ owner, count, path }))
  }, [indexedItems])
  const ownerGroups: Array<{ owner: string; count: number; path?: string }> = serverOwners
    ? serverOwners.map(({ owner, count }) => ({ owner, count }))
    : localOwnerGroups
  const activeOwner = serverOwners ? plugin : ownerFilter
  const chooseOwner = (owner: string) => { if (serverOwners) onPluginChange!(owner); else setOwnerFilter(owner) }

  const visibleItems = useMemo(() => {
    if (!ownerFilter || serverOwners) return indexedItems
    return indexedItems.filter(({ item }) => itemOwner(item) === ownerFilter)
  }, [indexedItems, ownerFilter, serverOwners])

  const counts = serverOwners
    ? { count: typeof total === 'number' ? total : indexedItems.length, pageOnly: false, ownerCountsPageOnly: false }
    : capabilityCountSummary({ pageCount: indexedItems.length, visibleCount: visibleItems.length, total, ownerFilter })
  const selected = visibleItems.find(({ id }) => id === selectedId)?.item ?? visibleItems[0]?.item ?? null
  const meta = kindCopy((message) => i18n.t(message))[kind]
  const Icon: typeof Terminal = KIND_ICONS[kind]

  useEffect(() => {
    setOwnerFilter('')
  }, [kind])

  useEffect(() => {
    if (!serverOwners && ownerFilter && !ownerGroups.some((group) => group.owner === ownerFilter)) {
      setOwnerFilter('')
    }
  }, [ownerFilter, ownerGroups, serverOwners])

  useEffect(() => {
    setSelectedId(visibleItems[0]?.id ?? null)
    setDetailsOpen(false)
    setSheetOpen(false)
  }, [visibleItems, kind])

  useEffect(() => {
    if (!narrow) setSheetOpen(false)
  }, [narrow])

  const selectItem = (id: string) => {
    setSelectedId(id)
    if (narrow) setSheetOpen(true)
  }

  if (!items.length) {
    const empty = capabilityEmptyState({ title: kind === 'components' ? i18n.t("组件") : meta.title, filter, total }, i18n.locale)
    return (
      <div className="console-runtime-empty">
        <Icon aria-hidden="true" />
        <div>
          <strong>{empty.title}</strong>
          <p>{empty.description}</p>
          {empty.clearFilter && onClearFilter ? <Button variant="secondary" size="sm" className="mt-3" onClick={onClearFilter}>{i18n.t("清除筛选")}</Button> : null}
        </div>
      </div>
    )
  }

  return (
    <section className="console-capability-explorer" aria-labelledby="capability-collection-title">
      <h2 id="capability-collection-title" className="sr-only">{meta.title}</h2>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2 text-xs text-muted-foreground">
        <div className="console-capability-count !flex-row !items-baseline !gap-1 !border-l-0 !pl-0 [&>strong]:!text-xs [&>strong]:!font-semibold [&>span]:!mt-0 [&>span]:!text-xs">
          <strong>{counts.count}</strong>
          <span>{kind === 'components' ? (counts.pageOnly ? i18n.t("个组件（本页）") : i18n.t("个组件")) : (counts.pageOnly ? i18n.t("项（本页）") : i18n.t("项"))}</span>
        </div>
        {kind === 'commands' && (
          <Button asChild size="sm" variant="secondary" className="h-7 px-2.5 text-xs">
            <Link to="/permissions"><ShieldCheck className="size-3.5 mr-1.5" />{i18n.t("查看权限说明")}</Link>
          </Button>
        )}
      </div>

      {ownerGroups.length > 1 ? (
        <div className="console-capability-owner-bar" role="group" aria-label={i18n.t("按所属插件筛选")}>
          {counts.ownerCountsPageOnly ? (
            <span className="console-capability-owner-scope" title={i18n.t("服务端共 {0} 项；插件筛选与计数只覆盖本页的 {1} 项", [total ?? indexedItems.length, indexedItems.length])}>{i18n.t("本页统计")}</span>
          ) : null}
          <button
            type="button"
            className={cn('console-capability-owner-pill', !activeOwner && 'is-active')}
            aria-pressed={!activeOwner}
            onClick={() => chooseOwner('')}
          >
            <span>{i18n.t("全部")}</span>
            <span className="console-capability-owner-count">{serverOwners ? allTotal ?? total ?? indexedItems.length : indexedItems.length}</span>
          </button>
          {ownerGroups.map(({ owner, count, path }) => {
            const active = activeOwner === owner
            return (
              <button
                key={owner}
                type="button"
                className={cn('console-capability-owner-pill', active && 'is-active')}
                aria-pressed={active}
                title={path ? i18n.t("由源文件路径推断：{0}", [path]) : undefined}
                onClick={() => chooseOwner(active ? '' : owner)}
              >
                <span>{owner}</span>
                <span className="console-capability-owner-count">{count}</span>
              </button>
            )
          })}
        </div>
      ) : null}

      <div className={cn("console-capability-workspace", kind === 'components' && "console-component-gallery-workspace")}>
        <div className="console-capability-collection">
          {kind === 'commands' ? (
            <CommandCatalog entries={entriesForKind(visibleItems, 'commands')} selectedId={selectedId} onSelect={selectItem} />
          ) : kind === 'middlewares' ? (
            <MiddlewarePipeline entries={entriesForKind(visibleItems, 'middlewares')} selectedId={selectedId} onSelect={selectItem} />
          ) : kind === 'components' ? (
            <ComponentGallery entries={entriesForKind(visibleItems, 'components')} selectedId={selectedId} readOnly={readOnly} onSelect={(id) => { setSelectedId(id); setDetailsOpen(true) }} />
          ) : kind === 'endpoints' ? (
            <EndpointGrid entries={entriesForKind(visibleItems, 'endpoints')} selectedId={selectedId} onSelect={selectItem} />
          ) : kind === 'bindings' ? (
            <BindingMap entries={entriesForKind(visibleItems, 'bindings')} selectedId={selectedId} onSelect={selectItem} />
          ) : kind === 'tools' ? (
            <ToolCatalog entries={entriesForKind(visibleItems, 'tools')} selectedId={selectedId} onSelect={selectItem} />
          ) : kind === 'prompt-sections' ? (
            <PromptSectionCatalog entries={entriesForKind(visibleItems, 'prompt-sections')} selectedId={selectedId} onSelect={selectItem} />
          ) : (
            <McpGrid entries={entriesForKind(visibleItems, 'mcp')} selectedId={selectedId} onSelect={selectItem} />
          )}
        </div>
        {kind === 'components' ? <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
          <DialogContent className="console-component-drawer" aria-describedby={undefined} onCloseAutoFocus={(event) => {
            event.preventDefault()
            document.getElementById(`component-card-${selectedId}`)?.focus()
          }}>
            <DialogTitle className="sr-only">{i18n.t("组件详情")}</DialogTitle>
            <CapabilityInspector kind={kind} item={selected} readOnly={readOnly} />
          </DialogContent>
        </Dialog> : narrow ? <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetContent side="right" className="console-capability-sheet" aria-describedby={undefined}>
            <SheetTitle className="sr-only">{i18n.t("能力详情")}</SheetTitle>
            <SheetClose asChild>
              <Button type="button" variant="ghost" size="sm" className="console-capability-sheet-back"><ArrowLeft className="size-4 mr-2" />{i18n.t("返回列表")}</Button>
            </SheetClose>
            <CapabilityInspector kind={kind} item={selected} readOnly={readOnly} />
          </SheetContent>
        </Sheet> : <CapabilityInspector kind={kind} item={selected} readOnly={readOnly} />}
      </div>
    </section>
  )
}

type Entry<K extends IntrospectionTab> = { kind: K; item: CapabilityRowMap[K]; id: string }
type AnyEntry = { kind: IntrospectionTab; item: CapabilityItem; id: string }
type CollectionProps<K extends IntrospectionTab> = { entries: Entry<K>[]; selectedId: string | null; onSelect(id: string): void }

function entriesForKind<K extends IntrospectionTab>(entries: readonly AnyEntry[], kind: K): Entry<K>[] {
  // The runtime tag is added alongside each row above; this is the sole union narrowing boundary.
  return entries.filter((entry) => entry.kind === kind) as Entry<K>[]
}

function SelectableCard<K extends IntrospectionTab>(props: CollectionProps<K> & { entry: Entry<K>; children: ReactNode; className?: string }) {
  const selected = props.entry.id === props.selectedId
  return (
    <ListItemButton
      type="button"
      className={cn('console-runtime-card', selected && 'is-selected', props.className)}
      aria-pressed={selected}
      onClick={() => props.onSelect(props.entry.id)}
    >
      {props.children}
    </ListItemButton>
  )
}

function CommandCatalog({ entries, selectedId, onSelect }: CollectionProps<'commands'>) {
  const i18n = useI18n()
  const [copiedId, setCopiedId] = useState<string | null>(null)

  async function copyCommand(id: string, item: CapabilityRowMap['commands']) {
    const commandText = extractCommandTrigger(item, false)
    if (!commandText) return
    try {
      await navigator.clipboard?.writeText(commandText)
      setCopiedId(id)
      setTimeout(() => setCopiedId((current) => current === id ? null : current), 1800)
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  return (
    <div className="console-runtime-command-list" aria-label={i18n.t("命令目录")}>
      {entries.map((entry) => {
        const parameters = list(entry.item.parameters)
        const permissions = list(entry.item.permissions)
        const copied = copiedId === entry.id
        const selected = entry.id === selectedId
        return (
          <div key={entry.id} className={cn('console-runtime-command-shell', selected && 'is-selected')}>
            <SelectableCard {...{ entry, entries, selectedId, onSelect }}>
              <span className="console-runtime-card-icon"><Terminal /></span>
              <span className="console-runtime-card-main">
                <strong className="font-mono">{text(entry.item.pattern, i18n.t("未命名命令"))}</strong>
                <small>{text(entry.item.desc, i18n.t("没有提供命令说明"))}</small>
                <span className="console-runtime-tags">
                  {parameters.length ? <Badge variant="outline">{parameters.length} {i18n.t(" 参数")}</Badge> : <Badge variant="secondary">{i18n.t("无参数")}</Badge>}
                  {permissions.length ? <Badge variant="outline"><ShieldCheck />{permissions.length} {i18n.t(" 权限")}</Badge> : null}
                </span>
                {(() => {
                  const provider = capabilityOwner(entry.item as Record<string, unknown>)
                  return <span className="console-runtime-source"><span title={provider.path ? i18n.t("由源文件路径推断：{0}", [provider.path]) : undefined}>{provider.name || 'runtime'}</span><ArrowRight /></span>
                })()}
              </span>
            </SelectableCard>
            <button
              type="button"
              className="console-capability-copy-pill"
              aria-label={i18n.t("复制命令")}
              onClick={() => void copyCommand(entry.id, entry.item)}
            >
              {copied ? <Check /> : <Copy />}
              <span>{copied ? i18n.t("已复制") : i18n.t("复制命令")}</span>
            </button>
          </div>
        )
      })}
    </div>
  )
}

function MiddlewarePipeline({ entries, selectedId, onSelect }: CollectionProps<'middlewares'>) {
  const i18n = useI18n()
  const phases = new Map<string, Entry<'middlewares'>[]>()
  // Host's MiddlewareIndex is the execution-order SSOT: phase → order → topology → id.
  // Preserve that projection order; regrouping must never invent a different pipeline.
  for (const entry of entries) {
    const phase = text(entry.item.phase, i18n.t("未分组阶段"))
    phases.set(phase, [...(phases.get(phase) ?? []), entry])
  }
  let sequence = 0
  return (
    <div className="console-runtime-pipeline" aria-label={i18n.t("中间件执行管线")}>
      {[...phases].map(([phase, phaseEntries]) => (
        <section key={phase} className="console-runtime-phase">
          <header><span>{phase}</span><small>{i18n.t("{0} 个阶段", [phaseEntries.length])}</small></header>
          <div>
            {phaseEntries.map((entry) => {
              sequence += 1
              return (
                <SelectableCard key={entry.id} {...{ entry, entries, selectedId, onSelect }} className="console-runtime-stage">
                  <span className="console-runtime-sequence">{String(sequence).padStart(2, '0')}</span>
                  <span className="console-runtime-card-main">
                    <strong>{text(entry.item.name, i18n.t("未命名中间件"))}</strong>
                    <small>{text(entry.item.target, i18n.t("全局目标"))} · {i18n.t("顺序")} {text(entry.item.order, i18n.t("自动"))}</small>
                  </span>
                  <Badge variant="outline">{text(entry.item.owner, 'runtime')}</Badge>
                </SelectableCard>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}

function ComponentGallery(props: CollectionProps<'components'> & { readOnly: boolean }) {
  const i18n = useI18n()
  const container = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState(() => masonryLayout(0, []))
  useEffect(() => {
    const root = container.current
    if (!root) return
    let frame = 0
    function measure() {
      if (!root) return
      const heights = [...root.querySelectorAll<HTMLElement>(':scope > article')].map(card => card.getBoundingClientRect().height)
      const parent = root.parentElement
      const padding = parent ? getComputedStyle(parent) : null
      const available = (parent?.clientWidth ?? root.clientWidth) - parseFloat(padding?.paddingLeft ?? '0') - parseFloat(padding?.paddingRight ?? '0')
      const next = masonryLayout(available, heights)
      setLayout(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
    }
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    })
    observer.observe(root.parentElement ?? root)
    for (const card of root.children) observer.observe(card)
    measure()
    return () => { observer.disconnect(); cancelAnimationFrame(frame) }
  }, [props.entries])
  return (
    <div ref={container} className="console-component-masonry" aria-label={i18n.t("组件画廊")} style={{ gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`, maxWidth: layout.maxWidth }}>
      {props.entries.map((entry, index) => <ComponentGalleryCard key={entry.id} entry={entry} position={layout.items[index]} selected={entry.id === props.selectedId} readOnly={props.readOnly} onSelect={() => props.onSelect(entry.id)} />)}
    </div>
  )
}

function ComponentGalleryCard({ entry, position, selected, readOnly, onSelect }: { entry: Entry<'components'>; position?: { column: number; row: number; span: number }; selected: boolean; readOnly: boolean; onSelect(): void }) {
  const i18n = useI18n()
  return <article className={cn('console-runtime-component', selected && 'is-selected')} style={position ? { gridColumn: position.column, gridRow: `${position.row} / span ${position.span}` } : undefined} onClick={(event) => {
    if ((event.target as Element).closest('button,a,input,textarea,summary')) return
    onSelect()
  }}>
    <GalleryPreview item={entry.item} readOnly={readOnly} />
    <ListItemButton id={`component-card-${entry.id}`} type="button" aria-label={i18n.t("查看 {0} 组件详情", [text(entry.item.name)])} aria-pressed={selected} onClick={onSelect}>
      <strong>{text(entry.item.name, i18n.t("未命名组件"))}</strong><small>{text(entry.item.owner, 'runtime')}</small>
    </ListItemButton>
  </article>
}

function EndpointGrid({ entries, selectedId, onSelect }: CollectionProps<'endpoints'>) {
  const i18n = useI18n()
  return (
    <div className="console-runtime-card-grid" aria-label={i18n.t("Endpoint 状态")}>
      {entries.map((entry) => {
        const online = entry.item.online === true || entry.item.connected === true
        const selected = entry.id === selectedId
        return (
          <div key={entry.id} className={cn('console-runtime-endpoint-shell', selected && 'is-selected')}>
            <SelectableCard {...{ entry, entries, selectedId, onSelect }} className="console-runtime-health-card">
              <span className={cn('console-runtime-health', online ? 'is-online' : 'is-offline')}>{online ? <CheckCircle2 /> : <Unplug />}</span>
              <span className="console-runtime-card-main">
                <span className="flex items-center justify-between gap-2">
                  <small>{text(entry.item.adapter, 'adapter')}</small>
                  <span className="inline-flex items-center gap-2 text-xs">
                    <span className={cn('console-runtime-status-dot', online ? 'is-online' : 'is-offline')} aria-hidden="true" />
                    <span>{online ? i18n.t("已连接") : i18n.t("未连接")}</span>
                  </span>
                </span>
                <strong>{text(entry.item.name, i18n.t("未命名 Endpoint"))}</strong>
                <span>{text(entry.item.status, online ? i18n.t("已连接") : i18n.t("未连接"))}</span>
              </span>
            </SelectableCard>
            <div className="console-runtime-endpoint-actions">
              <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs">
                <Link to="/scope"><MessageSquare className="size-3.5 mr-1" />{i18n.t("进入会话工作台")}</Link>
              </Button>
              <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs">
                <Link to="/ops/config"><Settings className="size-3.5 mr-1" />{i18n.t("管理配置")}</Link>
              </Button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function BindingMap({ entries, selectedId, onSelect }: CollectionProps<'bindings'>) {
  const i18n = useI18n()
  return (
    <div className="console-runtime-binding-list" aria-label={i18n.t("Agent 关系")}>
      {entries.map((entry) => {
        const servers = list(entry.item.mcpServers)
        return (
          <SelectableCard key={entry.id} {...{ entry, entries, selectedId, onSelect }} className="console-runtime-binding">
            <span className="console-runtime-node is-agent"><Bot /></span>
            <span className="console-runtime-card-main console-runtime-binding-agent"><small>Agent</small><strong>{text(entry.item.name)}</strong></span>
            <span className="console-runtime-edge"><ArrowRight /></span>
            <span className="console-runtime-node"><CircleDot /></span>
            <span className="console-runtime-card-main console-runtime-binding-provider"><small>{text(entry.item.provider, 'Provider')}</small><strong>{text(entry.item.model, i18n.t("默认模型"))}</strong></span>
            <span className="console-runtime-binding-meta">
              <Badge variant={servers.length ? 'outline' : 'secondary'}>{servers.length} MCP</Badge>
              {entry.item.hasAgentFile === true ? <Badge variant="outline"><FileCode2 />agent.md</Badge> : null}
            </span>
          </SelectableCard>
        )
      })}
    </div>
  )
}

function ToolCatalog({ entries, selectedId, onSelect }: CollectionProps<'tools'>) {
  const i18n = useI18n()
  return (
    <div className="console-runtime-card-grid" aria-label={i18n.t("工具目录")}>
      {entries.map((entry) => (
        <SelectableCard key={entry.id} {...{ entry, entries, selectedId, onSelect }} className="console-runtime-tool-card">
          <span className="console-runtime-card-icon"><Wrench /></span>
          <span className="console-runtime-card-main">
            <strong>{text(entry.item.name, i18n.t("未命名工具"))}</strong>
            <small>{text(entry.item.description, i18n.t("没有提供工具说明"))}</small>
          </span>
          <Badge variant="outline">{text(entry.item.source, 'runtime')}</Badge>
        </SelectableCard>
      ))}
    </div>
  )
}

function PromptSectionCatalog({ entries, selectedId, onSelect }: CollectionProps<'prompt-sections'>) {
  const i18n = useI18n()
  return (
    <div className="console-runtime-prompt-list" aria-label={i18n.t("提示词片段目录")}>
      {entries.map((entry) => {
        const profiles = list(entry.item.profiles)
        const platforms = list(entry.item.platforms)
        const retention = text(entry.item.retention, 'preferred')
        const contentChars = text(entry.item.contentChars, '0')
        const maxChars = entry.item.maxChars == null ? i18n.t("未限制") : i18n.t("{0} 上限", [text(entry.item.maxChars)])
        return (
          <SelectableCard key={entry.id} {...{ entry, entries, selectedId, onSelect }} className="console-runtime-prompt-card">
            <span className="console-runtime-card-icon"><ScrollText /></span>
            <span className="console-runtime-card-main">
              <span className="console-runtime-prompt-heading">
                <strong>{text(entry.item.title, text(entry.item.name, i18n.t("未命名片段")))}</strong>
                <Badge variant={retention === 'required' ? 'outline' : 'secondary'}>{retention}</Badge>
              </span>
              <small>{text(entry.item.owner, 'runtime')} · {text(entry.item.layer, 'context')} · {i18n.t("顺序")} {text(entry.item.order, '50')}</small>
              <span className="console-runtime-tags">
                {profiles.map((profile) => <Badge key={profile} variant="outline">{profile}</Badge>)}
                {platforms.map((platform) => <Badge key={platform} variant="secondary">{platform}</Badge>)}
                {!platforms.length ? <Badge variant="secondary">{i18n.t("全平台")}</Badge> : null}
              </span>
            </span>
            <span className="console-runtime-prompt-budget">
              <strong>{contentChars}</strong>
              <small>{i18n.t("字符上限")} · {maxChars}</small>
              <span>{i18n.t("代数")} {text(entry.item.generation, '—')}</span>
            </span>
          </SelectableCard>
        )
      })}
    </div>
  )
}

function McpGrid({ entries, selectedId, onSelect }: CollectionProps<'mcp'>) {
  const i18n = useI18n()
  return (
    <div className="console-runtime-card-grid" aria-label={i18n.t("MCP 服务")}>
      {entries.map((entry) => {
        // `idle`（待连接）/ `not_loaded`（未加载）是中性状态；只有 `failed` 标红。
        const state = mcpRowState(entry.item, i18n.locale)
        const connected = state.status === 'connected'
        return (
          <SelectableCard key={entry.id} {...{ entry, entries, selectedId, onSelect }} className="console-runtime-mcp-card">
            {/* The icon follows the same state as the badge (console#125): online, neutral, warning, destructive. */}
            <span className={cn('console-runtime-health', state.dot)} data-mcp-status={state.status}>{connected ? <PlugZap /> : <Unplug />}</span>
            <span className="console-runtime-card-main">
              <strong>{text(entry.item.name, i18n.t("未命名 MCP"))}</strong>
              <small>{state.detail}</small>
            </span>
            <Badge variant={state.tone}>{state.label}</Badge>
          </SelectableCard>
        )
      })}
    </div>
  )
}

/** Labels for the extra detail fields, translated through `t`. */
function propertyLabels(t: (message: string) => string): Record<string, string> {
  return {
    name: t('名称'), pattern: t('命令'), desc: t('说明'), description: t('说明'),
    owner: t('所属插件'), plugin: t('所属插件'), source: t('来源文件'),
    parameters: t('参数'), aliases: t('别名'), permissions: t('权限'),
    phase: t('阶段'), target: t('目标'), order: t('顺序'), adapter: t('适配器'),
    online: t('在线'), status: t('状态'), provider: t('模型提供方'), model: t('模型'),
    mcpServers: t('MCP 服务'), hasAgentFile: t('Agent 文件'),
    qualifiedName: t('完整名称'), title: t('标题'), layer: t('层级'),
    retention: t('保留策略'), maxChars: t('字符上限'), profiles: t('适用配置'),
    platforms: t('适用平台'), generation: t('运行代'), contentChars: t('内容字符数'),
    connected: t('已连接'), toolCount: t('工具数'), error: t('错误'), transport: t('传输方式'),
    pluginInstance: t('插件实例'), pluginPackage: t('所属包'), pluginName: t('所属插件'), instanceKey: t('实例标识'),
  }
}

/** MCP 详情里已由「连接状态」一节展示的字段。 */
const MCP_STATUS_KEYS = new Set(['connected', 'status', 'lastError', 'error'])

const STRUCTURED_KEYS = new Set([
  'previewProps',
  'pattern',
  'name',
  'desc',
  'description',
  'owner',
  'plugin',
  'source',
  'parameters',
  'aliases',
  'permissions',
  'profiles',
  'platforms',
  'mcpServers',
  'tools',
])

function CommandRunnerPanel({ item }: { item: CapabilityItem }) {
  const i18n = useI18n()
  const cacheScope = useInboxCacheScope()
  const primaryTrigger = useMemo(() => extractCommandTrigger(item, true), [item])
  const [commandText, setCommandText] = useState(primaryTrigger)
  const [endpoints, setEndpoints] = useState<PreviewEndpoint[]>([])
  const [endpointIndex, setEndpointIndex] = useState('')
  const [targetType, setTargetType] = useState<'private' | 'group' | 'channel'>('private')
  const [targetId, setTargetId] = useState('')
  const [loadingEndpoints, setLoadingEndpoints] = useState(false)
  const [sending, setSending] = useState(false)
  const [receipt, setReceipt] = useState<{ messageId?: string; adapter: string; endpointKey: string; channelType: string; channelId: string } | null>(null)
  const [runnerError, setRunnerError] = useState('')
  const loadSeqRef = useRef(0)
  const runSeqRef = useRef(0)

  useEffect(() => {
    setEndpoints([])
    setEndpointIndex('')
  }, [cacheScope])

  useEffect(() => {
    loadSeqRef.current++
    runSeqRef.current++
    setCommandText(primaryTrigger)
    setReceipt(null)
    setRunnerError('')
    setSending(false)
    setLoadingEndpoints(false)
  }, [primaryTrigger, cacheScope])

  async function loadChannels() {
    if (!isInboxCacheScopeActive(cacheScope)) return
    const seq = ++loadSeqRef.current
    setLoadingEndpoints(true)
    setRunnerError('')
    try {
      const rows = readPreviewEndpoints(await requestConsole({ type: ENDPOINT_RPC.LIST }), i18n.locale)
      if (seq !== loadSeqRef.current || !isInboxCacheScopeActive(cacheScope)) return
      setEndpoints(rows)
      if (rows.length && endpointIndex === '') {
        const onlineIndex = rows.findIndex((row) => row.connected)
        setEndpointIndex(String(onlineIndex >= 0 ? onlineIndex : 0))
      }
      if (!rows.length) {
        setRunnerError(i18n.t("当前 Host 没有可选择的账号；请先配置 Endpoint。"))
      }
    } catch (caught) {
      if (seq === loadSeqRef.current && isInboxCacheScopeActive(cacheScope)) {
        setRunnerError(caught instanceof Error ? caught.message : String(caught))
      }
    } finally {
      if (seq === loadSeqRef.current) {
        setLoadingEndpoints(false)
      }
    }
  }

  async function runCommand() {
    if (!isInboxCacheScopeActive(cacheScope)) return
    const selected = endpoints[Number(endpointIndex)]
    const trimmedCommand = commandText.trim()
    const trimmedTarget = targetId.trim()
    if (!selected) {
      setRunnerError(i18n.t("请选择目标 Endpoint"))
      return
    }
    if (!trimmedTarget) {
      setRunnerError(i18n.t("请选择会话类型并填写会话 ID"))
      return
    }
    if (!trimmedCommand) {
      setRunnerError(i18n.t("请输入要发送的命令内容"))
      return
    }
    const seq = ++runSeqRef.current
    setSending(true)
    setRunnerError('')
    setReceipt(null)
    try {
      const response = await requestConsole<{ messageId?: string }>({
        type: ENDPOINT_RPC.SEND_MESSAGE,
        adapter: selected.endpoint.adapter,
        endpointKey: selected.endpoint.id,
        channelId: trimmedTarget,
        channelType: targetType,
        content: trimmedCommand,
      })
      if (seq !== runSeqRef.current || !isInboxCacheScopeActive(cacheScope)) return
      setReceipt({
        messageId: response?.messageId,
        adapter: selected.endpoint.adapter,
        endpointKey: selected.endpoint.id,
        channelType: targetType,
        channelId: trimmedTarget,
      })
    } catch (caught) {
      if (seq === runSeqRef.current && isInboxCacheScopeActive(cacheScope)) {
        setRunnerError(caught instanceof Error ? caught.message : String(caught))
      }
    } finally {
      if (seq === runSeqRef.current) {
        setSending(false)
      }
    }
  }

  return (
    <section className="console-command-runner" aria-label={i18n.t("在线试跑 / 发送命令测试")}>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-xs font-semibold text-foreground">
          <Play className="size-3.5 text-primary" />
          {i18n.t("在线试跑 / 发送命令测试")}
        </span>
        <Button type="button" size="sm" variant="secondary" className="h-7 px-2 text-xs" disabled={loadingEndpoints} onClick={() => void loadChannels()}>
          {loadingEndpoints ? <Loader2 className="size-3 animate-spin mr-1" /> : <RefreshCw className="size-3 mr-1" />}
          {i18n.t("加载账号")}
        </Button>
      </div>
      <div className="mt-3 grid gap-2 text-xs">
        <label className="grid gap-1">
          <span className="text-muted-foreground">{i18n.t("命令内容")}</span>
          <Input
            aria-label={i18n.t("命令内容")}
            value={commandText}
            onChange={(event) => setCommandText(event.target.value)}
            placeholder={primaryTrigger || i18n.t("输入命令文本…")}
            className="font-mono text-xs"
          />
        </label>
        <label className="grid gap-1">
          <span className="text-muted-foreground">{i18n.t("目标账号")}</span>
          <SelectField
            aria-label={i18n.t("目标账号")}
            className="w-full"
            value={endpointIndex}
            onValueChange={setEndpointIndex}
            options={[
              { value: '', label: endpoints.length ? i18n.t("请选择账号") : i18n.t("请先点击“加载账号”") },
              ...endpoints.map((ep, idx) => ({
                value: String(idx),
                label: `${ep.name} · ${ep.endpoint.adapter}${ep.connected ? '' : i18n.t("（离线）")}`,
              })),
            ]}
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="grid gap-1">
            <span className="text-muted-foreground">{i18n.t("会话类型")}</span>
            <SelectField
              aria-label={i18n.t("会话类型")}
              className="w-full"
              value={targetType}
              onValueChange={(value) => setTargetType(value as 'private' | 'group' | 'channel')}
              options={[
                { value: 'private', label: i18n.t("私聊") },
                { value: 'group', label: i18n.t("群聊") },
                { value: 'channel', label: i18n.t("频道") },
              ]}
            />
          </label>
          <label className="grid gap-1">
            <span className="text-muted-foreground">{i18n.t("目标会话 ID")}</span>
            <Input
              aria-label={i18n.t("目标会话 ID")}
              value={targetId}
              onChange={(event) => setTargetId(event.target.value)}
              placeholder={i18n.t("会话 ID")}
              className="text-xs"
            />
          </label>
        </div>
        {runnerError ? <p role="alert" className="text-xs text-destructive">{runnerError}</p> : null}
        {receipt ? (
          <div className="rounded-md border border-border/70 bg-background/80 p-2 text-xs">
            <p className="font-medium text-foreground">
              {i18n.t("已发送执行")}{receipt.messageId ? ` · ID: ${receipt.messageId}` : ''}
            </p>
            <p className="mt-1 text-muted-foreground">
              {receipt.adapter} / {receipt.endpointKey} → {receipt.channelType}:{receipt.channelId}
            </p>
            <Link
              to={CONVERSATION_KINDS.includes(receipt.channelType as ConversationKind)
                ? conversationHref(receipt.adapter, receipt.endpointKey, receipt.channelType as ConversationKind, receipt.channelId, 'chat')
                : endpointHref(receipt.adapter, receipt.endpointKey, 'chat')}
              className="mt-1 inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              {i18n.t("进入会话工作台查看完整对话")}<ArrowRight className="size-3" />
            </Link>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button type="button" size="sm" disabled={sending || endpointIndex === '' || !targetId.trim() || !commandText.trim()} onClick={() => void runCommand()}>
            {sending ? <Loader2 className="size-3.5 animate-spin mr-2" /> : <Play className="size-3.5 mr-2" />}
            {i18n.t("发送执行")}
          </Button>
          <Button asChild size="sm" variant="ghost" className="h-8 text-xs">
            <Link to="/scope">{i18n.t("进入会话工作台")}<ArrowRight className="size-3.5 ml-1" /></Link>
          </Button>
        </div>
      </div>
    </section>
  )
}

function CapabilityInspector(props: {
  kind: IntrospectionTab
  item: CapabilityItem | null
  readOnly: boolean
}) {
  const i18n = useI18n()
  const labels = propertyLabels((message) => i18n.t(message))
  const { item, kind, readOnly } = props
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setCopied(false)
  }, [item, kind])

  if (!item) return null

  const ownerInfo = capabilityOwner(item as Record<string, unknown>)
  const owner = ownerInfo.name
  const ownerTitle = ownerInfo.path ? i18n.t("由源文件路径推断：{0}", [ownerInfo.path]) : undefined
  const description = typeof item.desc === 'string' && item.desc.trim()
    ? item.desc.trim()
    : typeof item.description === 'string' && item.description.trim()
      ? item.description.trim()
      : ''
  const parameters = list(item.parameters)
  const aliases = list(item.aliases)
  const permissions = list(item.permissions)
  const scopes = [...list(item.profiles), ...list(item.platforms), ...list(item.scopes)]
  const toolsAndServers = [...list(item.mcpServers), ...list(item.tools)]
  const endpointOnline = item.online === true || item.connected === true
  const mcpState = kind === 'mcp' ? mcpRowState(item, i18n.locale) : null
  const extraDetails = Object.entries(item).filter(([key, value]) => !STRUCTURED_KEYS.has(key) && !(mcpState && MCP_STATUS_KEYS.has(key)) && value != null && value !== '')

  async function copyCommandText() {
    if (!item) return
    const commandText = extractCommandTrigger(item, false)
    if (!commandText) return
    try {
      await navigator.clipboard?.writeText(commandText)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Ignore clipboard permission errors
    }
  }

  return (
    <aside className="console-capability-inspector" aria-label={i18n.t("能力详情")}>
      <header>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="console-eyebrow">{kind === 'components' ? i18n.t("组件详情") : i18n.t("能力详情")}</span>
          {mcpState ? (
            <span className="inline-flex items-center gap-2 text-xs font-medium">
              <span className={cn('console-runtime-status-dot', mcpState.dot)} aria-hidden="true" />
              <span>{mcpState.label}</span>
            </span>
          ) : kind === 'endpoints' ? (
            <span className="inline-flex items-center gap-2 text-xs font-medium">
              <span className={cn('console-runtime-status-dot', endpointOnline ? 'is-online' : 'is-offline')} aria-hidden="true" />
              <span>{endpointOnline ? i18n.t("已连接") : i18n.t("未连接")}</span>
            </span>
          ) : owner ? (
            <Badge variant="outline" title={ownerTitle}>{owner}</Badge>
          ) : null}
        </div>
        <h3 className={cn(kind === 'commands' && 'font-mono')}>{itemTitle(kind, item, i18n.locale)}</h3>
        {description ? <p>{description}</p> : null}
      </header>

      <div className="console-capability-inspector-actions">
        {kind === 'commands' ? (
          <Button type="button" size="sm" variant="secondary" onClick={() => void copyCommandText()}>
            {copied ? <Check className="size-3.5 mr-2" /> : <Copy className="size-3.5 mr-2" />}
            {copied ? i18n.t("已复制") : i18n.t("复制命令")}
          </Button>
        ) : null}
        {kind === 'commands' && extractCommandTrigger(item, true) ? (
          <Button asChild size="sm" variant="secondary"><Link to={permissionLinkFor(extractCommandTrigger(item, true), owner)}><ShieldCheck className="size-3.5 mr-2" />{i18n.t("查看此命令的权限说明")}</Link></Button>
        ) : null}
        {kind === 'bindings' ? (
          <Button asChild size="sm"><Link to="/agent/workbench">{i18n.t("查看机器人状态")}<ArrowRight /></Link></Button>
        ) : null}
        {kind === 'endpoints' ? (
          <>
            <Button asChild size="sm"><Link to="/scope">{i18n.t("进入会话工作台")}<ArrowRight /></Link></Button>
            <Button asChild size="sm" variant="secondary"><Link to="/ops/config"><Settings className="size-3.5 mr-2" />{i18n.t("管理配置")}</Link></Button>
          </>
        ) : null}
      </div>

      <div className="console-inspector-meta-grid">
        {owner ? (
          <div className="console-inspector-meta-card">
            <span>{i18n.t("所属插件")}</span>
            <strong title={ownerTitle}>{owner}</strong>
          </div>
        ) : null}
        {item.phase != null || item.order != null ? (
          <div className="console-inspector-meta-card">
            <span>{i18n.t("阶段")} / {i18n.t("顺序")}</span>
            <strong>{text(item.phase, i18n.t("默认"))} · #{text(item.order, i18n.t("自动"))}</strong>
          </div>
        ) : null}
        {item.adapter != null ? (
          <div className="console-inspector-meta-card">
            <span>{i18n.t("适配器")}</span>
            <strong>{text(item.adapter)}</strong>
          </div>
        ) : null}
        {item.provider != null || item.model != null ? (
          <div className="console-inspector-meta-card">
            <span>{i18n.t("模型")}</span>
            <strong>{text(item.provider, i18n.t("默认"))} / {text(item.model, i18n.t("默认模型"))}</strong>
          </div>
        ) : null}
      </div>

      {parameters.length > 0 || aliases.length > 0 ? (
        <div className="console-inspector-section">
          <div className="console-inspector-section-title">
            <span>{i18n.t("参数")} & {i18n.t("别名")}</span>
            <Badge variant="secondary">{parameters.length}</Badge>
          </div>
          <div className="console-code-list text-sm">
            {parameters.map((param, idx) => <InlineCode key={`param-${idx}`}>{param}</InlineCode>)}
            {aliases.map((alias, idx) => <InlineCode key={`alias-${idx}`} className="text-muted-foreground">{alias}</InlineCode>)}
          </div>
        </div>
      ) : null}

      {permissions.length > 0 ? (
        <div className="console-inspector-section">
          <div className="console-inspector-section-title">
            <span>{i18n.t("权限")}</span>
            <Badge variant="outline">{permissions.length}</Badge>
          </div>
          <div className="console-runtime-tags">
            {permissions.map((perm, idx) => <Badge key={`perm-${idx}`} variant="outline"><ShieldCheck />{perm}</Badge>)}
          </div>
        </div>
      ) : null}

      {scopes.length > 0 || toolsAndServers.length > 0 ? (
        <div className="console-inspector-section">
          <div className="console-inspector-section-title">
            <span>{scopes.length > 0 ? i18n.t("适用平台") : i18n.t("MCP 服务")}</span>
          </div>
          <div className="console-runtime-tags">
            {scopes.map((scope, idx) => <Badge key={`scope-${idx}`} variant="secondary">{scope}</Badge>)}
            {toolsAndServers.map((tool, idx) => <Badge key={`tool-${idx}`} variant="outline">{tool}</Badge>)}
          </div>
        </div>
      ) : null}

      {extraDetails.length > 0 ? (
        <dl className="console-capability-properties">
          {extraDetails.slice(0, 8).map(([key, value]) => (
            <div key={key}><dt className="shrink-0 whitespace-nowrap">{labels[key] ?? key}</dt><dd>{formatValue(value, i18n.locale)}</dd></div>
          ))}
        </dl>
      ) : null}

      {kind === 'mcp' ? <McpServerDetail item={item} /> : null}

      {kind === 'commands' && !readOnly ? <CommandRunnerPanel item={item} /> : null}

      {Object.prototype.hasOwnProperty.call(item, 'previewProps') ? (
        <details className="mt-3 rounded-lg border border-border/70 bg-muted/20 p-3 text-xs">
          <summary className="cursor-pointer font-medium text-muted-foreground">{i18n.t("示例参数")}</summary>
          <div className="mt-2"><JsonViewer value={item.previewProps} /></div>
        </details>
      ) : null}
      <details className="mt-3 rounded-lg border border-border/70 bg-muted/20 p-3 text-xs">
        <summary className="cursor-pointer font-medium text-muted-foreground">{i18n.t("查看 JSON 原文")}</summary>
        <div className="mt-2">
          <JsonViewer value={item} />
        </div>
      </details>
    </aside>
  )
}

function formatValue(value: unknown, locale: 'zh-CN' | 'en' = 'zh-CN'): ReactNode {
  if (typeof value === 'boolean') return <Badge variant={value ? 'outline' : 'secondary'}>{value ? translate(locale, "是") : translate(locale, "否")}</Badge>
  if (Array.isArray(value)) {
    if (!value.length) return <span className="text-muted-foreground">—</span>
    return <span className="console-runtime-tags">{value.map((entry, index) => <Badge key={`${String(entry)}-${index}`} variant="outline">{typeof entry === 'object' ? JSON.stringify(entry) : String(entry)}</Badge>)}</span>
  }
  if (typeof value === 'object') return <code>{JSON.stringify(value)}</code>
  return String(value)
}

