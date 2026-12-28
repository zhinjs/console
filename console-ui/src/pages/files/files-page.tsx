import { StatusState } from '../../components/StatusState'
import { useI18n } from '../../i18n'
import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import './file-tree.css'
import { type FileTreeNode } from '@zhin.js/client'
import { getConsoleTransport } from '../../utils/console-client'
import { RefreshCw, FolderOpen, Search, Info } from 'lucide-react'
import { Alert, AlertDescription, Button, Card, CardContent, ConfirmDialog, EmptyState, Input, PageHeader, ScrollArea } from '@zhin.js/ui'
import { OpsLoadState } from '../ops/load-state'
import { TreeNode } from './tree-node'
import { getFileIcon } from './file-icons'
import { FileEditor } from './file-editor'
import { createFileDraftSessions, type FileDraft } from './draft-session.mjs'
import { applyDirectoryListings, directoryListingFromReply, findTreeNode, locateTreePath, searchResultFromReply, searchTreeFiles } from './file-tree-model.mjs'
import { requestConsole } from '../../utils/console-rpc'
import { hasConsolePermission } from '../../utils/console-access.mjs'
import { useConsoleRead } from '../../hooks/use-console-read'
import { readErrorSummary } from '../../utils/read-error.mjs'
import { useInboxCacheScope } from '../../utils/useInboxCacheScope'
import { isInboxCacheScopeActive } from '../../utils/inbox-cache'
import { ConnectionRequiredState } from '../../components/connection-required'

// Navigation keeps drafts in memory only, scoped to the current Host client.
// A new connection/reset receives a new manager and cannot reuse old files.
const draftSessions = createFileDraftSessions()
let unloadGuardInstalled = false
function ensureUnloadGuard() {
  if (unloadGuardInstalled) return
  unloadGuardInstalled = true
  window.addEventListener('beforeunload', (event) => {
    if (!draftSessions.hasUnsaved(getConsoleTransport())) return
    event.preventDefault()
    event.returnValue = ''
  })
}

export default function FileManagePage() {
  const i18n = useI18n()
  const scope = useInboxCacheScope()
  if (!isInboxCacheScopeActive(scope)) return <ConnectionRequiredState title={i18n.t("项目文件")} />
  return <FileManageSession key={scope} />
}

function FileManageSession() {
  const i18n = useI18n()
  const readOnly = !hasConsolePermission('ops.files.write')
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedPath = searchParams.get('path') || null
  const fileManager = getConsoleTransport()
  const { data: snapshot, loaded, loading, error, cause: errorCause, refresh: loadSnapshot } = useConsoleRead<FileTreeNode[]>(async () => (await fileManager.getFileTree()).tree, [])
  // Directories read on their own (`files:tree { path }`) replace the snapshot's cut-off children.
  // An older Host answers the snapshot again instead; then listing stays off for this session.
  const [listings, setListings] = useState<ReadonlyMap<string, FileTreeNode[]>>(() => new Map())
  const [listingFailed, setListingFailed] = useState<ReadonlySet<string>>(() => new Set())
  const [listingSupport, setListingSupport] = useState<'unknown' | 'yes' | 'no'>('unknown')
  const pendingListings = useRef(new Set<string>())
  // Bumped by a refresh: a directory read sent before it must not write into the new snapshot.
  const listingGeneration = useRef(0)
  const tree = useMemo(() => applyDirectoryListings(snapshot, listings), [snapshot, listings])
  const listed = useMemo(() => new Set(listings.keys()), [listings])
  const loadTree = useCallback(() => {
    listingGeneration.current += 1
    pendingListings.current.clear()
    setListings(new Map())
    setListingFailed(new Set())
    return loadSnapshot()
  }, [loadSnapshot])
  const loadDirectory = useCallback((path: string) => {
    if (listingSupport === 'no' || listings.has(path) || pendingListings.current.has(path)) return
    pendingListings.current.add(path)
    const generation = listingGeneration.current
    const current = () => generation === listingGeneration.current
    void requestConsole<unknown>({ type: 'files:tree', path }).then(reply => {
      if (!current()) return
      const children = directoryListingFromReply(reply, path)
      if (!children) { setListingSupport('no'); return }
      setListingSupport('yes')
      setListings(previous => new Map(previous).set(path, children))
    }, (error: unknown) => {
      if (!current()) return
      // A Host that has no directory listing configured says so once; stop asking.
      if ((error as { code?: unknown } | null)?.code === 'files_directory_unavailable') { setListingSupport('no'); return }
      setListingFailed(previous => new Set(previous).add(path))
    }).finally(() => { if (current()) pendingListings.current.delete(path) })
  }, [listingSupport, listings])
  const readFile = async (path: string) => (await fileManager.readFile(path)).content
  const saveFile = (path: string, content: string) => fileManager.saveFile(path, content)
  ensureUnloadGuard()
  const session = draftSessions.get(fileManager)
  const [selectedFile, setSelectedFile] = useState<string | null>(session.selected)
  const [pendingSelection, setPendingSelection] = useState<{ path: string | null } | null>(null)
  const syncSelectionPath = useCallback((path: string | null) => {
    if (path === requestedPath) return
    setSearchParams(previous => {
      const next = new URLSearchParams(previous)
      if (path) next.set('path', path)
      else next.delete('path')
      return next
    }, { replace: true })
  }, [requestedPath, setSearchParams])
  const applySelection = useCallback((path: string | null) => {
    session.selected = path
    setSelectedFile(path)
    syncSelectionPath(path)
  }, [session, syncSelectionPath])
  const selectFile = useCallback((path: string | null) => {
    if (path === selectedFile) return
    if (selectedFile && session.drafts.has(selectedFile)) {
      setPendingSelection({ path })
      // A URL is a selection request, not permission to replace the current draft.
      // Consume it now so cancel/close cannot replay the same request on remount.
      syncSelectionPath(selectedFile)
      return
    }
    applySelection(path)
  }, [selectedFile, session, syncSelectionPath, applySelection])
  useEffect(() => {
    if (requestedPath) selectFile(requestedPath)
  }, [requestedPath, selectFile])
  // Expanded directories by path. Revealing a linked file opens each loaded ancestor; one past the
  // snapshot's depth is first read level by level (newer Hosts, see `loadDirectory`).
  const [expansion, setExpansion] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  const toggleDirectory = useCallback((path: string, next: boolean) => {
    setExpansion(previous => new Map(previous).set(path, next))
    if (!next) return
    // An empty directory in the snapshot may be the Host's depth cut-off: read it on its own.
    const node = findTreeNode(tree, path)
    if (node?.type === 'directory' && !node.children?.length && !listed.has(path)) {
      setListingFailed(previous => { if (!previous.has(path)) return previous; const copy = new Set(previous); copy.delete(path); return copy })
      loadDirectory(path)
    }
  }, [tree, listed, loadDirectory])
  const location = selectedFile && loaded ? locateTreePath(tree, selectedFile, listed) : null
  // A link past the snapshot's depth reads the deepest known ancestor, one level at a time.
  const beyondParent = location?.status === 'beyond-tree' ? location.ancestors[location.ancestors.length - 1] : undefined
  const locating = Boolean(beyondParent) && listingSupport !== 'no' && !listingFailed.has(beyondParent ?? '')
  useEffect(() => {
    if (beyondParent && locating) loadDirectory(beyondParent)
  }, [beyondParent, locating, loadDirectory])
  useEffect(() => {
    if (!selectedFile || !loaded) return
    const { ancestors } = locateTreePath(tree, selectedFile, listed)
    setExpansion(previous => {
      if (ancestors.every(path => previous.get(path) === true)) return previous
      const next = new Map(previous)
      for (const path of ancestors) next.set(path, true)
      return next
    })
  }, [selectedFile, tree, listed, loaded])
  const [searchQuery, setSearchQuery] = useState('')
  const searching = searchQuery.trim().length > 0
  // Newer Hosts search the whole project (`files:tree { query }`); until the answer comes, and on
  // older Hosts, the loaded snapshot is searched and the page says so.
  const [searchSupport, setSearchSupport] = useState<'unknown' | 'yes' | 'no'>('unknown')
  const [remoteSearch, setRemoteSearch] = useState<{ query: string; matches: FileTreeNode[]; truncated: boolean } | null>(null)
  // A query the Host could not search (network, too long…): the loaded snapshot answers it instead.
  const [failedQuery, setFailedQuery] = useState<string | null>(null)
  const searchUnsupported = searchSupport === 'no'
  useEffect(() => {
    const query = searchQuery.trim()
    if (!query || searchUnsupported) return
    let cancelled = false
    const timer = setTimeout(() => {
      requestConsole<unknown>({ type: 'files:tree', query }).then(reply => {
        if (cancelled) return
        const result = searchResultFromReply(reply)
        if (!result) { setSearchSupport('no'); return }
        setSearchSupport('yes')
        setRemoteSearch({ query, ...result })
      }, () => { if (!cancelled) setFailedQuery(query) })
    }, 250)
    return () => { cancelled = true; clearTimeout(timer) }
    // Only a change to "unsupported" matters: learning the Host searches must not resend the query.
  }, [searchQuery, searchUnsupported])
  const remote = remoteSearch && remoteSearch.query === searchQuery.trim() ? remoteSearch : null
  const remoteFailed = failedQuery !== null && failedQuery === searchQuery.trim()
  const localSearch = searching && !remote ? searchTreeFiles(tree, searchQuery) : null
  const search = remote ? { matches: remote.matches, total: remote.matches.length } : localSearch
  const chooseSearchResult = useCallback((path: string) => {
    setSearchQuery('')
    selectFile(path)
  }, [selectFile])
  const retryTree = loading ? undefined : () => void loadTree().catch(() => {})
  const treeError = error ? readErrorSummary(errorCause ?? error, i18n.t("文件列表"), i18n.locale) : null

  const updateDraft = useCallback((draft: FileDraft | null) => {
    if (!selectedFile) return
    if (draft) session.drafts.set(selectedFile, draft)
    else session.drafts.delete(selectedFile)
  }, [session, selectedFile])

  return (
    <div className="space-y-4">
      <PageHeader
        title={i18n.t("项目文件")}
        description={readOnly ? i18n.t("浏览工作空间配置与源码（只读）") : i18n.t("浏览和编辑工作空间配置与源码")}
        actions={
          <Button className="file-control" variant="secondary" size="sm" onClick={() => void loadTree().catch(() => {})} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1 ${loading ? 'animate-spin' : ''}`} />
            {i18n.t("刷新")}</Button>
        }
      />

      {selectedFile ? <p className="text-xs text-muted-foreground">{i18n.t("切换页面会保留本标签页内的未保存修改；刷新或关闭标签页前请保存。文件列表刷新不会重新加载编辑内容。")}</p> : null}

      {treeError && tree.length > 0 ? (
        <OpsLoadState compact error={error ?? ''} cause={errorCause} resource={i18n.t("文件列表")} permissions={['ops.files.read']} onRetry={retryTree} />
      ) : null}

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          <div className="flex flex-col lg:flex-row h-[max(20rem,min(100dvh-20rem,600px))] lg:h-[max(24rem,calc(100dvh-17rem))]">
            <div
              className={`w-full min-w-0 lg:w-64 border-b lg:border-b-0 lg:border-r flex-col shrink-0 ${
                selectedFile ? 'hidden lg:flex' : 'flex flex-1 lg:flex-none'
              }`}
            >
              <div className="px-3 py-2 border-b bg-muted/30">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{i18n.t("文件浏览器")}</span>
              </div>
              {tree.length > 0 ? (
                <div className="px-2 py-2 border-b space-y-1">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <Input type="search" aria-label={i18n.t("搜索文件名")} placeholder={i18n.t("搜索文件名…")} value={searchQuery} onChange={event => setSearchQuery(event.target.value)} className="pl-10" />
                  </div>
                  {searching ? <p className="text-xs text-muted-foreground">{remote
                    ? remote.truncated
                      ? i18n.t("已搜索整个项目，结果较多，只显示前 {0} 个，请输入更具体的名称。", [remote.matches.length])
                      : i18n.t("已搜索整个项目。")
                    : searchSupport === 'yes' && !remoteFailed
                      ? i18n.t("正在搜索整个项目…")
                      : i18n.t("仅搜索已加载的目录：Host 文件树只返回有限层级，更深的文件不会出现在结果中。")}</p> : null}
                </div>
              ) : null}
              {location && location.status !== 'found' && !searching ? (
                <p className="flex items-start gap-2 px-3 py-2 border-b text-xs text-muted-foreground" role="status">
                  <Info className="w-3.5 h-3.5 mt-1 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 break-all">{location.status === 'beyond-tree'
                    ? locating
                      ? i18n.t("正在文件树中定位 {0}…", [selectedFile ?? ''])
                      : i18n.t("{0} 超出 Host 文件树返回的目录深度，无法在文件树中定位，已直接打开。", [selectedFile ?? ''])
                    : location.status === 'directory'
                      ? i18n.t("{0} 是目录，请在文件树中选择其中的文件。", [selectedFile ?? ''])
                      : i18n.t("文件树中没有 {0}：该路径可能不存在、被隐藏或不在可管理范围内。", [selectedFile ?? ''])}</span>
                </p>
              ) : null}
              <ScrollArea className="file-tree-scroll flex-1 min-w-0 w-full">
                <div className="p-1">
                  {loading && tree.length === 0 ? (
                    <div className="flex items-center justify-center py-8">
                      <RefreshCw className="w-4 h-4 animate-spin text-muted-foreground" />
                    </div>
                  ) : treeError && tree.length === 0 ? (
                    <OpsLoadState compact error={error ?? ''} cause={errorCause} resource={i18n.t("文件列表")} permissions={['ops.files.read']} onRetry={retryTree} className="mx-2 my-1" />
                  ) : tree.length === 0 && !loaded ? (
                    <EmptyState compact title={i18n.t("等待读取文件列表")} />
                  ) : tree.length === 0 ? (
                    <StatusState kind="empty" compact className="mx-2 my-1" title={i18n.t("暂无文件")} description={i18n.t("项目目录里还没有可显示的文件。")}
                      actions={retryTree ? <Button className="file-control" size="sm" variant="secondary" onClick={retryTree}>{i18n.t("重新读取")}</Button> : undefined} />
                  ) : search ? (
                    search.matches.length === 0 ? (
                      <p className="px-3 py-4 text-sm text-muted-foreground break-all">{remote
                        ? i18n.t("项目中没有名称包含「{0}」的文件。", [searchQuery.trim()])
                        : i18n.t("已加载的目录中没有名称包含「{0}」的文件。", [searchQuery.trim()])}</p>
                    ) : (
                      <>
                        {search.matches.map(node => (
                          <button
                            key={node.path}
                            type="button"
                            data-search-result="true"
                            className={`w-full min-w-0 flex items-center gap-2 px-2 py-1 text-sm rounded-sm text-left hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${node.path === selectedFile ? 'bg-primary-soft text-brand-text font-medium' : ''}`}
                            title={node.path}
                            aria-current={node.path === selectedFile ? 'true' : undefined}
                            onClick={() => chooseSearchResult(node.path)}
                          >
                            {getFileIcon(node.name)}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate">{node.name}</span>
                              <span className="block truncate text-xs text-muted-foreground">{node.path}</span>
                            </span>
                          </button>
                        ))}
                        {search.total > search.matches.length ? <p className="px-3 py-2 text-xs text-muted-foreground">{i18n.t("仅显示前 {0} 个，共 {1} 个", [search.matches.length, search.total])}</p> : null}
                      </>
                    )
                  ) : (
                    tree.map((node) => (
                      <TreeNode
                        key={node.path}
                        node={node}
                        selectedPath={selectedFile}
                        onSelect={selectFile}
                        expansion={expansion}
                        onToggle={toggleDirectory}
                      />
                    ))
                  )}
                </div>
              </ScrollArea>
            </div>

            <div className={`flex-1 min-w-0 min-h-0 ${selectedFile ? 'flex flex-col' : 'hidden lg:block'}`}>
              {selectedFile ? (
                <FileEditor
                  key={selectedFile}
                  filePath={selectedFile}
                  readFile={readFile}
                  saveFile={saveFile}
                  readOnly={readOnly}
                  onClose={() => selectFile(null)}
                  draft={session.drafts.get(selectedFile)}
                  onDraftChange={updateDraft}
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center p-8 text-center">
                  <span className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[color:var(--console-border-subtle)] bg-[hsl(var(--console-sunken))] text-[hsl(var(--console-primary))]">
                    <FolderOpen className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="text-[15px] font-semibold text-foreground">
                    {error || !loaded
                      ? i18n.t("等待加载工作区文件")
                      : i18n.t("选择文件开始查看或编辑")}
                  </h3>
                  <p className="mt-1 max-w-md text-xs text-muted-foreground">
                    {error || !loaded
                      ? i18n.t("文件列表尚未读取成功，请先重试或使用有权限的身份连接。")
                      : readOnly
                        ? i18n.t("从左侧选择文件查看，或点击下方快捷入口。")
                        : i18n.t("从左侧选择文件编辑，或点击下方快捷入口。")}
                  </p>
                  {loaded && !error && tree.length > 0 ? (
                    <div className="mt-6 grid w-full max-w-lg grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
                      {tree
                        .filter((node) => node.type === 'file')
                        .sort((a, b) => {
                          const priority = ['zhin.config.yml', 'plugin.ts', 'package.json', 'README.md', 'tsconfig.json']
                          const ia = priority.indexOf(a.name)
                          const ib = priority.indexOf(b.name)
                          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
                        })
                        .slice(0, 4)
                        .map((node) => (
                          <button
                            key={node.path}
                            type="button"
                            onClick={() => selectFile(node.path)}
                            className="flex items-center gap-2.5 rounded-sm border border-[color:var(--console-border-subtle)] bg-[hsl(var(--console-surface))] px-3.5 py-2.5 text-left transition-colors hover:border-[hsl(var(--console-primary-line))] hover:bg-[hsl(var(--console-primary-soft)/0.5)] cursor-pointer"
                          >
                            {getFileIcon(node.name)}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-semibold text-foreground">{node.name}</span>
                              <span className="block truncate text-[11px] text-muted-foreground">{node.path}</span>
                            </span>
                          </button>
                        ))}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
      <ConfirmDialog
        open={pendingSelection !== null}
        onOpenChange={open => { if (!open) setPendingSelection(null) }}
        title={i18n.t("放弃未保存的修改？")}
        description={i18n.t("将放弃 {0} 的修改{1}。", [selectedFile ?? '', pendingSelection?.path ? i18n.t("并切换文件") : i18n.t("并关闭文件")])}
        confirmLabel={pendingSelection?.path ? i18n.t("放弃并切换") : i18n.t("放弃并关闭")}
        cancelLabel={i18n.t("继续编辑")}
        variant="destructive"
        onConfirm={() => {
          if (!pendingSelection) return
          if (selectedFile) session.drafts.delete(selectedFile)
          applySelection(pendingSelection.path)
          setPendingSelection(null)
        }}
      />
    </div>
  )
}
