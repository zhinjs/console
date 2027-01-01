import { StatusState } from '../../components/StatusState'
import { useI18n } from '../../i18n'
import { useState, useEffect, useCallback, useRef } from 'react'
import { Save, Loader2, AlertCircle, CheckCircle, X, RefreshCw } from 'lucide-react'
import { Alert, AlertDescription, Badge, Button, ConfirmDialog } from '@zhin.js/ui'
import { CodeEditor } from './code-editor'
import { getFileIcon } from './file-icons'
import { getLanguage } from './language'
import { ApplyFeedback, type ApplyOutcome } from '../../components/ApplyFeedback'
import { outcomeFromFileSave } from '../../components/apply-outcome-model.mjs'
import { readErrorSummary } from '../../utils/read-error.mjs'

export function FileEditor({
  filePath,
  readFile,
  saveFile,
  onClose,
  readOnly,
  draft,
  onDraftChange,
}: {
  filePath: string
  readFile: (path: string) => Promise<string>
  saveFile: (path: string, content: string) => Promise<unknown>
  onClose: () => void
  readOnly: boolean
  draft?: { content: string; originalContent: string }
  onDraftChange: (draft: { content: string; originalContent: string } | null) => void
}) {
  const i18n = useI18n()
  const [content, setContent] = useState(draft?.content ?? '')
  const [originalContent, setOriginalContent] = useState(draft?.originalContent ?? '')
  const [loading, setLoading] = useState(!draft)
  const [saving, setSaving] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string; details?: string } | null>(null)

  // What the save did to the running instance, when the Host has something to say (`at`: one panel per save).
  const [applied, setApplied] = useState<{ outcome: ApplyOutcome; at: number } | null>(null)

  const [loaded, setLoaded] = useState(Boolean(draft))
  const readFileRef = useRef(readFile)
  readFileRef.current = readFile
  const restoredDraft = useRef(draft)
  const saveInFlight = useRef(false)

  const messages = useRef(i18n)
  messages.current = i18n

  const loadContent = useCallback(async (cancelled?: () => boolean) => {
    setLoading(true)
    setMessage(null)
    try {
      const text = await readFileRef.current(filePath)
      // 切换文件后旧 readFile 晚返回时直接丢弃，避免覆盖新文件内容（及随后 Ctrl+S 写脏数据）
      if (cancelled?.()) return
      setContent(text)
      setOriginalContent(text)
      setLoaded(true)
    } catch (err) {
      if (cancelled?.()) return
      setMessage({ type: 'error', text: readErrorSummary(err, messages.current.t("文件内容"), messages.current.locale), details: err instanceof Error ? err.message : String(err) })
    } finally {
      if (!cancelled?.()) setLoading(false)
    }
  }, [filePath])

  useEffect(() => {
    if (restoredDraft.current) return
    let cancelled = false
    void loadContent(() => cancelled)
    return () => {
      cancelled = true
    }
  }, [loadContent])

  const handleSave = useCallback(async () => {
    if (readOnly || !loaded || saveInFlight.current) return
    saveInFlight.current = true
    setSaving(true)
    setMessage(null)
    setApplied(null)
    try {
      const outcome = outcomeFromFileSave(await saveFile(filePath, content), filePath)
      onDraftChange(null)
      setOriginalContent(content)
      if (outcome) setApplied({ outcome, at: Date.now() })
      else setMessage({ type: 'success', text: i18n.t("已保存") })
    } catch (err) {
      setMessage({ type: 'error', text: i18n.t("保存失败，未保存修改已保留。请重试。"), details: err instanceof Error ? err.message : String(err) })
    } finally {
      saveInFlight.current = false
      setSaving(false)
    }
  }, [filePath, content, readOnly, saveFile, loaded, onDraftChange, i18n])

  const dirty = content !== originalContent
  useEffect(() => {
    onDraftChange(dirty ? { content, originalContent } : null)
  }, [content, originalContent, dirty, onDraftChange])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault()
        if (!readOnly && dirty && !saving) void handleSave()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [dirty, saving, handleSave, readOnly])

  const fileName = filePath.split('/').pop() || filePath
  // A failed read has no content to edit: show the error with retry, never an empty buffer.
  const readFailed = !loaded && message?.type === 'error'

  if (loading) {
    return (
      <StatusState kind="loading" compact className="m-4" title={i18n.t("加载中...")} />
    )
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b bg-muted/30 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          {getFileIcon(fileName)}
          <span className="text-sm font-medium truncate" title={filePath}>{filePath}</span>
          {dirty && <Badge variant="secondary" size="sm" className="shrink-0">{i18n.t("未保存")}</Badge>}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Button className="file-control" size="sm" variant="ghost" disabled={saving} onClick={onClose} title={i18n.t("关闭")} aria-label={i18n.t("关闭文件")}>
            <X className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {readFailed && message ? (
        <div className="flex-1 min-h-0 overflow-auto p-4">
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription className="space-y-2">
              <p>{message.text}</p>
              {message.details ? <details><summary className="cursor-pointer">{i18n.t("技术详情")}</summary><pre className="mt-2 whitespace-pre-wrap break-words text-xs">{message.details}</pre></details> : null}
              <Button className="file-control" variant="secondary" size="sm" onClick={() => loadContent()}>
                <RefreshCw className="w-4 h-4 mr-1" />
                {i18n.t("重试")}</Button>
            </AlertDescription>
          </Alert>
        </div>
      ) : <>
      {draft && dirty && <p className="px-4 pt-2 text-xs text-muted-foreground">{i18n.t("已恢复本标签页内的未保存修改。刷新或关闭标签页前请保存。")}</p>}
      {message && (
        <Alert variant={message.type === 'error' ? 'destructive' : 'success'} className="mx-4 mt-2 py-2">
          {message.type === 'error'
            ? <AlertCircle className="h-4 w-4" />
            : <CheckCircle className="h-4 w-4" />}
          <AlertDescription>{message.text}{message.details ? <details className="mt-2"><summary className="cursor-pointer">{i18n.t("技术详情")}</summary><pre className="mt-2 whitespace-pre-wrap break-words text-xs">{message.details}</pre></details> : null}</AlertDescription>
        </Alert>
      )}

      {applied && <ApplyFeedback key={applied.at} outcome={applied.outcome} className="mx-4 mt-2" />}

      <div className="flex-1 min-h-0">
        <CodeEditor
          value={content}
          onChange={setContent}
          language={getLanguage(fileName)}
          readOnly={readOnly || !loaded || saving}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 px-3 sm:px-4 py-2 border-t bg-muted/30">
        {!readOnly && <Button className="file-control" variant={dirty ? 'primary' : 'secondary'} size="sm" onClick={() => void handleSave()} disabled={saving || !dirty || !loaded}>
          {saving
            ? <><Loader2 className="w-4 h-4 mr-1 animate-spin" />{i18n.t("保存中...")}</>
            : <><Save className="w-4 h-4 mr-1" />{i18n.t("保存")}</>}
        </Button>}
        {!readOnly && dirty && (
          <Button className="file-control" variant="secondary" size="sm" disabled={saving} onClick={() => setDiscardOpen(true)}>
            {i18n.t("撤销更改")}</Button>
        )}
        <span className="text-xs text-muted-foreground sm:ml-auto basis-full sm:basis-auto">
          {readOnly ? i18n.t("只读 · {0} 行", [content.split('\n').length]) : i18n.t("{0} 行 · Ctrl+S 保存", [content.split('\n').length])}
        </span>
      </div>
      <ConfirmDialog
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        title={i18n.t("放弃未保存的修改？")}
        description={i18n.t("将恢复 {0} 上次保存的内容。", [filePath])}
        confirmLabel={i18n.t("放弃修改")}
        cancelLabel={i18n.t("继续编辑")}
        variant="destructive"
        onConfirm={() => { setContent(originalContent); setMessage(null) }}
      />
      </>}
    </div>
  )
}
