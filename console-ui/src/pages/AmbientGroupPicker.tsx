import { StatusState } from '../components/StatusState'
import { useI18n } from '../i18n'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, Plus, X } from 'lucide-react'
import { requestConsole } from '../utils/console-rpc'
import { useInboxCacheScope } from '../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../utils/inbox-cache'
import { ENDPOINT_RPC } from '../contracts/zhin-console'
import { Badge, Button, ErrorAlert } from '@zhin.js/ui'
import { describeReadFailure } from './ambient-engagement-model.mjs'
import {
  addManualGroups,
  buildGroupCatalog,
  groupNamesFromCatalog,
  groupOutsideReason,
  groupPickerView,
  groupsOutsideCatalog,
  manualGroupCandidate,
  matchesAllGroupOption,
  readGroupEndpoints,
  toggleGroupSelection,
  type GroupCatalog,
  type GroupListResult,
  type GroupOutsideReason,
} from './ambient-group-picker-model.mjs'

export interface AmbientGroupCatalogRead {
  loading: boolean
  error: string | null
  catalog: GroupCatalog | null
  retry: () => void
}

export interface AmbientGroupPickerProps {
  groupScope?: 'all' | 'some'
  onScopeChange?: (scope: 'all' | 'some') => void
  groups: string[]
  onChange: (groups: string[]) => void
  readOnly?: boolean
  /** The group lists when the parent reads them (it also needs them); otherwise the picker reads them. */
  read?: AmbientGroupCatalogRead
  /** The list was opened: with 「所有群」 the group lists are needed only from then on. */
  onOpen?: () => void
}

export interface AmbientGroupPickerViewProps extends Omit<AmbientGroupPickerProps, 'onOpen'> {
  read: AmbientGroupCatalogRead
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

type NavOption =
  | { kind: 'all' }
  | { kind: 'manual' }
  | { kind: 'group'; value: string }

const LISTBOX_ID = 'ambient-group-listbox'

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Group lists of every connected account, read only while the picker is shown (or, with `enabled`
 * false, not at all until it turns true). One account failing does not hide the others.
 */
export function useAmbientGroupCatalog(enabled = true): AmbientGroupCatalogRead & { invalidate: () => void } {
  const i18n = useI18n()
  const scope = useInboxCacheScope()
  // What a read belongs to: a list read for another connection (or language) is never shown.
  const readKey = `${scope ?? ''}\u0000${i18n.locale}`
  const sequence = useRef(0)
  // The last read that finished for `readKey`: turning `enabled` off and on again does not re-read it.
  const finished = useRef('')
  const [state, setState] = useState<Omit<AmbientGroupCatalogRead, 'retry'> & { readFor: string }>({ loading: true, error: null, catalog: null, readFor: '' })
  const load = useCallback(async () => {
    const request = ++sequence.current
    // A read that fails or is cancelled leaves nothing finished, so the next `enabled` reads again.
    finished.current = ''
    const current = () => request === sequence.current && isInboxCacheScopeActive(scope)
    setState({ loading: true, error: null, catalog: null, readFor: readKey })
    try {
      const all = readGroupEndpoints(await requestConsole({ type: ENDPOINT_RPC.LIST }), i18n.locale)
      const endpoints = all.filter((endpoint) => endpoint.connected)
      const results = await Promise.all(endpoints.map((endpoint): Promise<GroupListResult> =>
        requestConsole<{ groups?: unknown }>({ type: ENDPOINT_RPC.GROUPS, adapter: endpoint.adapter, endpointKey: endpoint.name }).then(
          (result) => ({ adapter: endpoint.adapter, endpoint: endpoint.name, groups: result?.groups ?? [] }),
          (error: unknown) => ({ adapter: endpoint.adapter, endpoint: endpoint.name, error: errorText(error) }),
        )))
      if (current()) { finished.current = readKey; setState({ loading: false, error: null, catalog: buildGroupCatalog(results, all), readFor: readKey }) }
    } catch (error) {
      if (current()) setState({ loading: false, error: errorText(error), catalog: null, readFor: readKey })
    }
  }, [scope, i18n.locale, readKey])
  useEffect(() => {
    if (!enabled || finished.current === readKey) return
    void load()
    return () => { sequence.current += 1 }
  }, [load, enabled, readKey])
  const { readFor, ...read } = state
  return { ...(readFor === readKey ? read : { loading: enabled, error: null, catalog: null }), retry: () => { void load() },
    /** The next time `enabled` turns true the lists are read again. */
    invalidate: () => { finished.current = '' } }
}

/** Why a selected group is not in the group lists (shown next to 「不在群列表中」). */
function outsideReasonText(reason: GroupOutsideReason, t: (message: string) => string): string {
  switch (reason) {
    case 'no-account': return t('没有这个平台的账号。')
    case 'offline': return t('这个平台的账号都不在线，读不到群列表。')
    case 'unread': return t('这个平台的群列表没读到，见下方原因。')
    case 'no-list': return t('这个平台没有列出任何群（如 QQ 官方机器人拿不到群列表），无法核对。')
    default: return t('在线账号的群列表里没有这个群，机器人可能已退群。')
  }
}

export function AmbientGroupPicker({
  groupScope = 'some',
  onScopeChange,
  groups,
  onChange,
  readOnly = false,
  read: parentRead,
  onOpen,
}: AmbientGroupPickerProps) {
  const [openedOnce, setOpenedOnce] = useState(groupScope === 'some')
  const ownRead = useAmbientGroupCatalog(!parentRead && (groupScope === 'some' || openedOnce))
  return (
    <AmbientGroupPickerView
      groupScope={groupScope}
      onScopeChange={onScopeChange}
      groups={groups}
      onChange={onChange}
      read={parentRead ?? ownRead}
      readOnly={readOnly}
      onOpenChange={(nextOpen) => { if (nextOpen) { setOpenedOnce(true); onOpen?.() } }}
    />
  )
}

/** `readOnly`: the selection cannot change (no write permission); searching and re-reading the list still work. */
export function AmbientGroupPickerView({
  groupScope = 'some',
  onScopeChange,
  groups,
  onChange,
  read,
  readOnly = false,
  defaultOpen = false,
  onOpenChange,
}: AmbientGroupPickerViewProps) {
  const i18n = useI18n()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [open, setOpenState] = useState(defaultOpen)
  const [query, setQuery] = useState('')
  const [manualInvalid, setManualInvalid] = useState<string[]>([])
  const [activeIndex, setActiveIndex] = useState(-1)

  const setOpen = useCallback((next: boolean) => {
    setOpenState(next)
    onOpenChange?.(next)
    if (!next) setActiveIndex(-1)
  }, [onOpenChange])

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [open, setOpen])

  const trimmedQuery = query.trim()
  const view = groupPickerView({ loading: read.loading, error: read.error, catalog: read.catalog, query })
  const catalog = read.catalog ?? { sections: [], failures: [] }
  const names = groupNamesFromCatalog(catalog)
  const outsideGroups = groupScope === 'some' && read.catalog ? groupsOutsideCatalog(groups, read.catalog) : []
  const outside = new Set(outsideGroups)
  const listUsable = view.kind === 'ready' || view.kind === 'no-match'
  const groupListLabel = i18n.t("群列表")
  const groupListError = (failure: { text: string; detail: string }) =>
    failure.detail ? i18n.t("{0}读取失败：{1}", [groupListLabel, failure.detail]) : failure.text

  const showAllOption = matchesAllGroupOption(query)
  const effectiveSelected = groupScope === 'all' ? [] : groups
  const manualCandidate = !readOnly ? manualGroupCandidate(effectiveSelected, query) : null

  const navOptions = useMemo<NavOption[]>(() => {
    const items: NavOption[] = []
    if (showAllOption) items.push({ kind: 'all' })
    if (manualCandidate) items.push({ kind: 'manual' })
    if (view.kind === 'ready') {
      for (const section of view.sections) {
        for (const group of section.groups) items.push({ kind: 'group', value: group.value })
      }
    }
    return items
  }, [showAllOption, manualCandidate, view])

  const selectAll = () => {
    if (readOnly) return
    onScopeChange?.('all')
    setQuery('')
    setManualInvalid([])
    setOpen(false)
  }

  const selectGroup = (value: string) => {
    if (readOnly) return
    setManualInvalid([])
    if (groupScope === 'all') {
      onScopeChange?.('some')
      onChange([value])
      return
    }
    onChange(toggleGroupSelection(groups, value))
  }

  const removeGroup = (value: string) => {
    if (readOnly) return
    onChange(groups.filter((item) => item !== value))
  }

  const clearAllChip = () => {
    if (readOnly) return
    onScopeChange?.('some')
    onChange([])
    inputRef.current?.focus()
  }

  const addManualFromQuery = () => {
    if (readOnly || trimmedQuery === '') return
    const result = addManualGroups(effectiveSelected, query)
    setManualInvalid(result.invalid)
    if (result.invalid.length > 0) return
    if (groupScope === 'all') onScopeChange?.('some')
    if (result.groups !== effectiveSelected) onChange(result.groups)
    setQuery('')
  }

  const activateOption = (option: NavOption) => {
    if (option.kind === 'all') { selectAll(); return }
    if (option.kind === 'manual') { addManualFromQuery(); return }
    selectGroup(option.value)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault()
        setOpen(false)
      }
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (!open) { setOpen(true); setActiveIndex(navOptions.length > 0 ? 0 : -1); return }
      if (navOptions.length > 0) setActiveIndex((prev) => (prev + 1) % navOptions.length)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) { setOpen(true); setActiveIndex(navOptions.length > 0 ? navOptions.length - 1 : -1); return }
      if (navOptions.length > 0) setActiveIndex((prev) => (prev <= 0 ? navOptions.length - 1 : prev - 1))
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      if (open && activeIndex >= 0 && activeIndex < navOptions.length) {
        activateOption(navOptions[activeIndex])
        return
      }
      if (!readOnly && trimmedQuery !== '') {
        addManualFromQuery()
      }
      return
    }
    if (event.key === 'Backspace' && query === '' && !readOnly) {
      if (groupScope === 'all') {
        onScopeChange?.('some')
        onChange([])
      } else if (groups.length > 0) {
        onChange(groups.slice(0, -1))
      }
    }
  }

  const hasChips = groupScope === 'all' || groups.length > 0
  let optionCursor = 0
  const allOptionIndex = showAllOption ? optionCursor++ : -1
  const manualOptionIndex = manualCandidate ? optionCursor++ : -1

  return (
    <div ref={containerRef} className="relative space-y-2">
      <div
        data-group-combobox=""
        onClick={() => { inputRef.current?.focus(); setOpen(true) }}
        className={`flex min-h-10 w-full cursor-text flex-wrap items-center gap-1.5 rounded-md border border-input px-2.5 py-1.5 text-sm shadow-xs transition-colors focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/40 ${readOnly ? 'bg-muted/40' : 'bg-background'}`}
      >
        {groupScope === 'all' ? (
          <span
            data-group-chip="all"
            className="inline-flex max-w-full items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary"
          >
            <span>{i18n.t("全部")}</span>
            <button
              type="button"
              disabled={readOnly}
              aria-label={i18n.t("移除 {0}", [i18n.t("全部")])}
              onClick={(event) => { event.stopPropagation(); clearAllChip() }}
              className="rounded-sm p-0.5 hover:bg-primary/20 disabled:pointer-events-none disabled:opacity-50"
            >
              <X className="size-3" />
            </button>
          </span>
        ) : (
          groups.map((group) => {
            const name = names.get(group)
            const isOutside = outside.has(group)
            const reason = isOutside && read.catalog ? groupOutsideReason(group, read.catalog) : null
            const tooltip = reason ? `${group} — ${outsideReasonText(reason, i18n.t)}` : group
            return (
              <span
                key={group}
                data-group-chip={group}
                title={tooltip}
                className={`inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${isOutside ? 'border-warning/40 bg-warning/10 text-foreground' : 'border-border bg-secondary text-secondary-foreground'}`}
              >
                <span className="max-w-48 truncate">{name ?? group}</span>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label={i18n.t("移除 {0}", [name ?? group])}
                  onClick={(event) => { event.stopPropagation(); removeGroup(group) }}
                  className="rounded-sm p-0.5 hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
                >
                  <X className="size-3" />
                </button>
              </span>
            )
          })
        )}

        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={LISTBOX_ID}
          aria-label={i18n.t("搜索群名、群号或输入平台:群号")}
          placeholder={hasChips ? i18n.t("搜索或输入 平台:群号…") : i18n.t("搜索群名、群号，或输入 平台:群号")}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value)
            setManualInvalid([])
            setActiveIndex(-1)
            if (!open) setOpen(true)
          }}
          onKeyDown={handleKeyDown}
          style={{ outline: 'none', boxShadow: 'none' }}
          className="min-w-28 flex-1 border-0 bg-transparent py-0.5 text-sm shadow-none outline-none ring-0 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 [outline:none!important] placeholder:text-muted-foreground"
        />

        <button
          type="button"
          tabIndex={-1}
          aria-label={open ? i18n.t("收起群列表") : i18n.t("展开群列表")}
          onClick={(event) => { event.stopPropagation(); setOpen(!open) }}
          className="ml-auto rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <ChevronDown className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {manualInvalid.length > 0 ? (
        <p role="alert" className="text-xs text-destructive">
          {i18n.t("群的写法是「平台:群号」，例如 qq:123456。这些需要改一下：{0}", [manualInvalid.join('、')])}
        </p>
      ) : null}

      {open ? (
        <div
          id={LISTBOX_ID}
          role="listbox"
          aria-multiselectable="true"
          className="z-30 max-h-72 overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {showAllOption ? (
            <button
              type="button"
              role="option"
              aria-selected={groupScope === 'all'}
              disabled={readOnly}
              data-group-option="all"
              onMouseDown={(event) => event.preventDefault()}
              onClick={selectAll}
              className={`flex w-full items-center gap-2 rounded-sm px-2.5 py-2 text-left text-sm transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60 ${activeIndex === allOptionIndex ? 'bg-accent' : ''}`}
            >
              <span className={`flex size-4 shrink-0 items-center justify-center rounded-sm border ${groupScope === 'all' ? 'border-primary bg-primary text-primary-foreground' : 'border-input'}`}>
                {groupScope === 'all' ? <Check className="size-3" /> : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="font-medium">{i18n.t("全部")}</span>
                <span className="ml-2 text-xs text-muted-foreground">{i18n.t("对所有群生效")}</span>
              </span>
            </button>
          ) : null}

          {manualCandidate ? (
            <button
              type="button"
              role="option"
              aria-selected={false}
              data-group-option="manual-add"
              onMouseDown={(event) => event.preventDefault()}
              onClick={addManualFromQuery}
              className={`flex w-full items-center gap-2 rounded-sm px-2.5 py-2 text-left text-sm font-medium text-primary transition-colors hover:bg-accent ${activeIndex === manualOptionIndex ? 'bg-accent' : ''}`}
            >
              <Plus className="size-4 shrink-0" />
              <span className="truncate">{i18n.t("添加「{0}」", [trimmedQuery])}</span>
            </button>
          ) : null}

          {(showAllOption || manualCandidate) ? <div className="my-1 border-t" /> : null}

          {view.kind === 'loading' ? <StatusState kind="loading" compact title={i18n.t("正在读取群列表…")} onRetry={read.retry} /> : null}
          {view.kind === 'denied' ? (
            <p role="status" className="px-2.5 py-2 text-xs text-muted-foreground">
              {describeReadFailure(view.error, groupListLabel, i18n.locale).text} {i18n.t("可以直接在输入框填写「平台:群号」后按回车添加。")}
            </p>
          ) : null}
          {/* The group picker keeps the reason inline: ErrorAlert has no 技术详情 (#64 ambient-read-error-raw covers status / settings only). */}
          {view.kind === 'error' ? (
            <div className="p-1">
              <ErrorAlert error={groupListError(describeReadFailure(view.error, groupListLabel, i18n.locale))} onRetry={read.retry} />
            </div>
          ) : null}
          {view.kind === 'empty' ? (
            <p className="px-2.5 py-2 text-xs text-muted-foreground">
              {view.noOnlineAccount
                ? i18n.t("没有在线的账号，读不到群列表。可以直接输入「平台:群号」按回车添加。")
                : i18n.t("在线账号里没有读到群。可以直接输入「平台:群号」按回车添加。")}
            </p>
          ) : null}
          {view.kind === 'no-match' && !manualCandidate ? (
            <p className="px-2.5 py-2 text-xs text-muted-foreground">
              {i18n.t("没有群名、群号或账号包含「{0}」的群，可输入「平台:群号」直接添加。", [trimmedQuery])}
            </p>
          ) : null}
          {view.kind === 'ready' ? (
            <div className="space-y-1">
              {view.sections.map((section) => (
                <div key={section.key} role="group" aria-label={`${section.endpoint} · ${section.adapter}`} className="py-0.5">
                  <div className="px-2.5 py-1 text-xs font-medium text-muted-foreground">{section.endpoint} · {section.adapter}</div>
                  {section.groups.map((group) => {
                    const idx = optionCursor++
                    const checked = groupScope === 'some' && groups.includes(group.value)
                    return (
                      <button
                        key={group.value}
                        type="button"
                        role="option"
                        aria-selected={checked}
                        disabled={readOnly}
                        data-group-option={group.value}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => selectGroup(group.value)}
                        className={`flex w-full items-start gap-2 rounded-sm px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60 ${activeIndex === idx ? 'bg-accent' : ''}`}
                      >
                        <span className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-sm border ${checked ? 'border-primary bg-primary text-primary-foreground' : 'border-input'}`}>
                          {checked ? <Check className="size-3" /> : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block break-all leading-snug">{group.name || group.id}</span>
                          <span className="console-table-sub block break-all">{group.value}</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          ) : null}

          {listUsable && catalog.failures.length > 0 ? (
            <div role="status" className="mt-1 space-y-1 border-t px-2.5 py-2 text-xs text-warning">
              {catalog.failures.map((failure) => (
                <p key={`${failure.adapter}/${failure.endpoint}`} className="break-all">
                  {i18n.t("{0}（{1}）的群列表没读到：{2}", [failure.endpoint, failure.adapter, failure.error])}
                </p>
              ))}
              <Button type="button" variant="secondary" size="sm" onClick={read.retry}>{i18n.t("重新读取群列表")}</Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {outsideGroups.length > 0 && read.catalog ? (
        <ul aria-label={i18n.t("不在群列表中的已选群")} className="space-y-1 rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-xs">
          {outsideGroups.map((group) => {
            const reason = groupOutsideReason(group, read.catalog)
            return (
              <li key={group} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-medium break-all">{group}</span>
                <Badge variant="secondary">{i18n.t("不在群列表中")}</Badge>
                {reason ? <span className="text-muted-foreground">{outsideReasonText(reason, i18n.t)}</span> : null}
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}
