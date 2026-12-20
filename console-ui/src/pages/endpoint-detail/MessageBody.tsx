import { translate } from '../../i18n/locale.mjs'
import { useI18n } from '../../i18n'
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react'
import {
  AlertCircle,
  Braces,
  Check,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  ImageOff,
  Link as LinkIcon,
  Loader2,
  MessagesSquare,
  Music,
  Pause,
  Play,
  Quote,
  RefreshCw,
  Video,
} from 'lucide-react'
import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@zhin.js/console-ui'
import { MarkdownContent, pickMediaRawUrl, resolveMediaSrc } from '@zhin.js/client'
import type { ReceivedMessage } from './types'
import { historyMediaKind, isUnsavedHistoryMedia, pickMessageMediaRaw, unsavedHistoryMediaLabel } from './media-source.mjs'
import { extractForwardMeta, normalizeForwardResponse, type ForwardEntry } from './forward-history-model.mjs'
import {
  extractButtonRows,
  extractCardMeta,
  extractMusicMeta,
  fileTypeBadge,
  formatSegmentFileSize,
  urlDomain,
  isButtonSegmentType,
  resolveMentionName,
  resolveReplyReference,
  safeExternalUrl,
  summarizeButtonSegment,
  tokenizeTextLinks,
  type NormalizedButton,
  type ResolvedReplyReference,
} from './rich-segments-model.mjs'
import {
  createMediaProxyCache,
  getMediaOriginalUrl,
  getMediaThumbnailUrl,
  isMixedContentUrl,
  type MediaProxyCache,
} from './media-thumbnail-url.mjs'
import { requestConsole } from '../../utils/console-rpc'

export type ProxyMediaKind = 'image' | 'video' | 'audio' | 'file'

export interface MediaProxyContextValue {
  proxyMedia: (url: string, kind?: ProxyMediaKind) => Promise<string | null>
}

const MediaProxyContext = createContext<MediaProxyContextValue | null>(null)

function extractProxiedDataUrl(response: unknown): string | null {
  if (!response || typeof response !== 'object') return null
  const record = response as Record<string, unknown>
  const nested = record.data && typeof record.data === 'object' ? (record.data as Record<string, unknown>) : null
  const candidate = record.dataUrl ?? nested?.dataUrl ?? record.url ?? nested?.url
  if (typeof candidate !== 'string') return null
  const trimmed = candidate.trim()
  if (!trimmed) return null
  return /^(?:data:|https?:\/\/)/i.test(trimmed) ? trimmed : null
}

export function MediaProxyProvider({
  adapter,
  endpointId,
  children,
}: {
  adapter: string
  endpointId: string
  children: ReactNode
}) {
  const cacheRef = useRef<MediaProxyCache | null>(null)
  if (!cacheRef.current) cacheRef.current = createMediaProxyCache(100)
  const inFlightRef = useRef<Map<string, Promise<string | null>>>(new Map())

  const value = useMemo<MediaProxyContextValue>(() => ({
    proxyMedia: async (url, kind = 'image') => {
      const cleanUrl = url.trim()
      if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) return null
      const cacheKey = `${adapter}:${endpointId}:${kind}:${cleanUrl}`
      const cached = cacheRef.current?.get(cacheKey)
      if (cached) return cached
      const existing = inFlightRef.current.get(cacheKey)
      if (existing) return existing

      const pending = requestConsole<unknown>({
        type: 'endpoint.proxy_media',
        url: cleanUrl,
        adapter,
        endpoint: endpointId,
        kind,
      })
        .then((response) => {
          const resolved = extractProxiedDataUrl(response)
          if (resolved) cacheRef.current?.set(cacheKey, resolved)
          return resolved
        })
        .catch(() => null)
        .finally(() => {
          inFlightRef.current.delete(cacheKey)
        })

      inFlightRef.current.set(cacheKey, pending)
      return pending
    },
  }), [adapter, endpointId])

  return <MediaProxyContext.Provider value={value}>{children}</MediaProxyContext.Provider>
}

const MemberNameContext = createContext<ReadonlyMap<string, string> | null>(null)

export function MemberNameProvider({
  memberNameMap,
  children,
}: {
  memberNameMap: ReadonlyMap<string, string>
  children: ReactNode
}) {
  return <MemberNameContext.Provider value={memberNameMap}>{children}</MemberNameContext.Provider>
}

export interface ReplyContextValue {
  resolveReply: (data: Record<string, unknown>, locale: 'zh-CN' | 'en') => ResolvedReplyReference
  onJumpToMessage?: (messageId: string) => void
}

const ReplyContext = createContext<ReplyContextValue | null>(null)

export function ReplyProvider({
  messages,
  onJumpToMessage,
  children,
}: {
  messages: readonly ReceivedMessage[]
  onJumpToMessage?: (messageId: string) => void
  children: ReactNode
}) {
  const value = useMemo<ReplyContextValue>(
    () => ({
      resolveReply: (data, locale) =>
        resolveReplyReference(data, messages, locale, (content) => messageContentSummary(content, 80, locale)),
      onJumpToMessage,
    }),
    [messages, onJumpToMessage],
  )
  return <ReplyContext.Provider value={value}>{children}</ReplyContext.Provider>
}

export interface ForwardViewerContextValue {
  adapter: string
  endpointId: string
  sceneType?: string
  sceneId?: string
  cache: Map<string, ForwardEntry[]>
}

const ForwardViewerContext = createContext<ForwardViewerContextValue | null>(null)

export function ForwardViewerProvider({
  adapter,
  endpointId,
  sceneType,
  sceneId,
  children,
}: {
  adapter: string
  endpointId: string
  sceneType?: string
  sceneId?: string
  children: ReactNode
}) {
  const cacheRef = useRef<Map<string, ForwardEntry[]>>(new Map())
  const value = useMemo(
    () => ({ adapter, endpointId, sceneType, sceneId, cache: cacheRef.current }),
    [adapter, endpointId, sceneType, sceneId],
  )
  return <ForwardViewerContext.Provider value={value}>{children}</ForwardViewerContext.Provider>
}

export interface ButtonActionContextValue {
  onButtonClick?: (button: NormalizedButton) => void | Promise<void>
}

const ButtonActionContext = createContext<ButtonActionContextValue | null>(null)

export function ButtonActionProvider({
  onButtonClick,
  children,
}: {
  onButtonClick?: (button: NormalizedButton) => void | Promise<void>
  children: ReactNode
}) {
  const value = useMemo<ButtonActionContextValue>(() => ({ onButtonClick }), [onButtonClick])
  return <ButtonActionContext.Provider value={value}>{children}</ButtonActionContext.Provider>
}

type MessageSegment = ReceivedMessage['content'][number]

function segmentData(seg: MessageSegment): Record<string, unknown> {
  return (seg.data ?? {}) as Record<string, unknown>
}

function stringifyValue(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00'
  const s = Math.floor(seconds)
  const mins = Math.floor(s / 60)
  const rest = s % 60
  return `${mins}:${String(rest).padStart(2, '0')}`
}

function renderLinkifiedText(text: string, keyPrefix: string, counter: { index: number }): Array<string | ReactElement> {
  const tokens = tokenizeTextLinks(text)
  const out: Array<string | ReactElement> = []
  for (const token of tokens) {
    if (token.type === 'link') {
      out.push(
        <a
          key={`${keyPrefix}-link-${counter.index++}`}
          href={token.href}
          target="_blank"
          rel="noreferrer"
          className="im-inline-link im-message-link"
        >
          {token.label}
        </a>,
      )
    } else {
      out.push(token.value)
    }
  }
  return out
}

function renderInlineText(text: string, keyPrefix: string) {
  const parts: Array<string | ReactElement> = []
  const regex = /(`[^`]+`)|(\*\*([^*]+)\*\*)/g
  const counter = { index: 0 }
  let last = 0
  let match: RegExpExecArray | null

  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) {
      parts.push(...renderLinkifiedText(text.slice(last, match.index), keyPrefix, counter))
    }
    const raw = match[0]
    if (match[1]) {
      parts.push(
        <code key={`${keyPrefix}-code-${counter.index++}`} className="im-inline-code">
          {raw.slice(1, -1)}
        </code>,
      )
    } else if (match[2]) {
      parts.push(
        <strong key={`${keyPrefix}-strong-${counter.index++}`} className="font-semibold">
          {renderLinkifiedText(match[3], `${keyPrefix}-strong`, counter)}
        </strong>,
      )
    }
    last = regex.lastIndex
  }

  if (last < text.length) {
    parts.push(...renderLinkifiedText(text.slice(last), keyPrefix, counter))
  }
  return parts
}

function TextContent({ text }: { text: string }) {
  return (
    <span className="im-text-body">
      {text.split('\n').map((line, idx, arr) => (
        <span key={idx}>
          {renderInlineText(line, `text-${idx}`)}
          {idx < arr.length - 1 ? <br /> : null}
        </span>
      ))}
    </span>
  )
}

function MediaFallback({ label, detail }: { label: string; detail?: string }) {
  return (
    <span className="im-media-missing">
      <ImageOff className="h-3.5 w-3.5" />
      {label}
      {detail ? <span className="truncate">{detail}</span> : null}
    </span>
  )
}

type ImageLoadPhase = 'direct-thumb' | 'direct-original' | 'proxy-loading' | 'proxy-ready' | 'failed'

function ImageSegment({ seg }: { seg: MessageSegment }) {
  const i18n = useI18n()
  const mediaProxy = useContext(MediaProxyContext)
  const d = segmentData(seg)
  const raw = pickMessageMediaRaw(d, pickMediaRawUrl)
  const src = resolveMediaSrc(raw, 'image')
  const label = stringifyValue(d.name ?? d.filename ?? (d.media as { file_name?: unknown } | undefined)?.file_name) || i18n.t("图片")

  const thumbSrc = useMemo(() => (src ? getMediaThumbnailUrl(src) : ''), [src])
  const originalSrc = useMemo(() => (src ? getMediaOriginalUrl(src) : ''), [src])
  const shouldPreferProxy = Boolean(src && mediaProxy && isMixedContentUrl(src))

  const [phase, setPhase] = useState<ImageLoadPhase>(() => {
    if (shouldPreferProxy) return 'proxy-loading'
    return thumbSrc && thumbSrc !== originalSrc ? 'direct-thumb' : 'direct-original'
  })
  const [proxiedSrc, setProxiedSrc] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [retryKey, setRetryKey] = useState(0)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null)

  useEffect(() => {
    setProxiedSrc(null)
    setLoaded(false)
    setLightboxSrc(null)
    if (shouldPreferProxy) {
      setPhase('proxy-loading')
    } else {
      setPhase(thumbSrc && thumbSrc !== originalSrc ? 'direct-thumb' : 'direct-original')
    }
  }, [src, thumbSrc, originalSrc, shouldPreferProxy, retryKey])

  useEffect(() => {
    if (phase !== 'proxy-loading' || !mediaProxy || !originalSrc) return
    let cancelled = false
    void mediaProxy.proxyMedia(originalSrc, 'image').then((dataUrl) => {
      if (cancelled) return
      if (dataUrl) {
        setProxiedSrc(dataUrl)
        setPhase('proxy-ready')
      } else {
        setPhase('failed')
      }
    })
    return () => {
      cancelled = true
    }
  }, [phase, mediaProxy, originalSrc, retryKey])

  if (!src) return <MediaFallback label={i18n.t("[图片]")} />

  const displaySrc =
    phase === 'proxy-ready'
      ? proxiedSrc
      : phase === 'direct-thumb'
        ? thumbSrc
        : phase === 'direct-original'
          ? originalSrc
          : null

  const handleImageError = () => {
    setLoaded(false)
    if (phase === 'direct-thumb' && originalSrc && originalSrc !== thumbSrc) {
      setPhase('direct-original')
      return
    }
    if (mediaProxy && phase !== 'proxy-loading' && phase !== 'proxy-ready') {
      setPhase('proxy-loading')
      return
    }
    setPhase('failed')
  }

  const handleRetry = () => {
    setRetryKey((k) => k + 1)
  }

  const effectiveLightboxSrc = lightboxSrc || proxiedSrc || originalSrc

  const handleLightboxError = () => {
    if (!mediaProxy || !originalSrc || effectiveLightboxSrc === proxiedSrc || lightboxSrc) return
    void mediaProxy.proxyMedia(originalSrc, 'image').then((dataUrl) => {
      if (dataUrl) setLightboxSrc(dataUrl)
    })
  }

  if (phase === 'failed') {
    return (
      <div className="im-image-fallback" role="group" aria-label={label}>
        <ImageOff className="h-4 w-4 shrink-0" aria-hidden />
        <span className="truncate">{i18n.t("图片加载失败")}</span>
        <button
          type="button"
          className="im-image-fallback-action"
          onClick={handleRetry}
        >
          <RefreshCw className="h-3 w-3" aria-hidden />
          {i18n.t("重试")}
        </button>
        {/^https?:\/\//i.test(originalSrc) ? (
          <a href={originalSrc} target="_blank" rel="noreferrer" className="im-image-fallback-action">
            <ExternalLink className="h-3 w-3" aria-hidden />
            {i18n.t("打开原图")}
          </a>
        ) : null}
      </div>
    )
  }

  return (
    <>
      <figure className={loaded ? 'im-media-card im-image-card is-loaded' : 'im-media-card im-image-card is-loading'}>
        <button
          type="button"
          className="im-image-trigger"
          onClick={() => {
            if (loaded) setLightboxOpen(true)
          }}
          disabled={!loaded}
          aria-label={i18n.t("放大查看图片：{0}", [label])}
          title={i18n.t("点击查看大图")}
        >
          {!loaded ? <span className="im-image-skeleton" aria-hidden /> : null}
          {displaySrc ? (
            <img
              key={`${retryKey}-${phase}`}
              src={displaySrc}
              alt={label}
              className="im-image-thumb"
              referrerPolicy="no-referrer"
              onLoad={() => setLoaded(true)}
              onError={handleImageError}
            />
          ) : null}
        </button>
      </figure>
      <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
        <DialogContent className="im-lightbox-dialog">
          <DialogHeader>
            <DialogTitle className="truncate text-sm">{label}</DialogTitle>
            <DialogDescription className="sr-only">{i18n.t("图片大图预览")}</DialogDescription>
          </DialogHeader>
          <div className="im-lightbox-stage">
            <img
              src={effectiveLightboxSrc}
              alt={label}
              className="im-lightbox-image"
              referrerPolicy="no-referrer"
              onError={handleLightboxError}
            />
          </div>
          <div className="im-lightbox-footer">
            <span className="truncate">{label}</span>
            {/^https?:\/\//i.test(originalSrc) ? (
              <a href={originalSrc} target="_blank" rel="noreferrer">
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                {i18n.t("打开原图")}
              </a>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

function VideoSegment({ seg }: { seg: MessageSegment }) {
  const i18n = useI18n()
  const d = segmentData(seg)
  const raw = pickMessageMediaRaw(d, pickMediaRawUrl)
  const src = resolveMediaSrc(raw, 'video')
  const label = stringifyValue(d.name ?? d.filename ?? raw) || i18n.t("视频")
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [src])

  if (!src) return <MediaFallback label={i18n.t("[视频]")} />

  if (failed) {
    return (
      <div className="im-media-error-fallback" role="group" aria-label={label}>
        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
        <span className="im-media-error-text">{i18n.t("浏览器暂不支持播放此格式或链接已过期")}</span>
        <a
          href={src}
          target="_blank"
          rel="noreferrer"
          download={stringifyValue(d.name ?? d.filename) || undefined}
          className="im-image-fallback-action"
        >
          <ExternalLink className="h-3 w-3" aria-hidden />
          {i18n.t("打开或下载")}
        </a>
      </div>
    )
  }

  return (
    <figure className="im-media-card im-video-card">
      <div className="im-media-label">
        <Video className="h-4 w-4" />
        <span className="truncate">{label}</span>
      </div>
      <video
        src={src}
        controls
        playsInline
        preload="metadata"
        className="im-video-player"
        onError={() => setFailed(true)}
      />
      <figcaption className="im-media-caption">
        <span>{i18n.t("视频消息")}</span>
        <a href={src} target="_blank" rel="noreferrer" title={i18n.t("打开视频")}>
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </figcaption>
    </figure>
  )
}

function AudioSegment({ seg }: { seg: MessageSegment }) {
  const i18n = useI18n()
  const d = segmentData(seg)
  const raw = pickMessageMediaRaw(d, pickMediaRawUrl)
  const src = resolveMediaSrc(raw, 'audio')
  const audioRef = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(Number(d.duration ?? 0))
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
    setPlaying(false)
    setCurrent(0)
  }, [src])

  if (!src) return <MediaFallback label={i18n.t("[语音]")} />

  if (failed) {
    return (
      <div className="im-media-error-fallback" role="group" aria-label={i18n.t("语音消息")}>
        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
        <span className="im-media-error-text">{i18n.t("浏览器暂不支持播放此格式或链接已过期")}</span>
        <a
          href={src}
          target="_blank"
          rel="noreferrer"
          download={stringifyValue(d.name ?? d.filename) || undefined}
          className="im-image-fallback-action"
        >
          <Download className="h-3 w-3" aria-hidden />
          {i18n.t("打开或下载")}
        </a>
      </div>
    )
  }

  const toggle = () => {
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) {
      void audio.play().catch(() => {
        setPlaying(false)
        setFailed(true)
      })
    } else {
      audio.pause()
    }
  }

  return (
    <div className="im-audio-card">
      <button type="button" className="im-audio-play" onClick={toggle} aria-label={playing ? i18n.t("暂停语音") : i18n.t("播放语音")}>
        {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
      </button>
      <div className="im-audio-main">
        <div className="im-audio-title">
          <Music className="h-3.5 w-3.5" />
          <span>{i18n.t("语音消息")}</span>
          <span className="im-audio-time">{formatDuration(current)} / {formatDuration(duration)}</span>
        </div>
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={Math.min(current, duration || current)}
          className="im-audio-range"
          aria-label={i18n.t("播放进度")}
          aria-valuetext={Number.isFinite(duration) && duration > 0
            ? i18n.t("已播放 {0}，共 {1}", [formatDuration(current), formatDuration(duration)])
            : i18n.t("已播放 {0}", [formatDuration(current)])}
          onChange={(e) => {
            const next = Number(e.target.value)
            setCurrent(next)
            if (audioRef.current) audioRef.current.currentTime = next
          }}
        />
      </div>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => {
          setPlaying(false)
          setFailed(true)
        }}
        onTimeUpdate={(e) => setCurrent((e.currentTarget as HTMLAudioElement).currentTime)}
        onLoadedMetadata={(e) => setDuration((e.currentTarget as HTMLAudioElement).duration)}
      />
    </div>
  )
}

function FileSegment({ seg }: { seg: MessageSegment }) {
  const i18n = useI18n()
  const d = segmentData(seg)
  const media = d.media && typeof d.media === 'object' ? d.media as Record<string, unknown> : {}
  const name = stringifyValue(d.name ?? d.filename ?? media.file_name ?? d.file) || i18n.t("文件")
  const size = formatSegmentFileSize(d.size ?? d.fileSize ?? media.size)
  const badge = fileTypeBadge(name)
  const rawSource = stringifyValue(
    pickMessageMediaRaw(d, (data) => stringifyValue(data?.url ?? data?.src ?? data?.path) || undefined) ??
      d.url ??
      d.src ??
      d.path,
  ).trim()
  const rawUrl = safeExternalUrl(rawSource) ?? (/^data:/iu.test(rawSource) ? rawSource : null)

  const inner = (
    <>
      <span className="im-file-info">
        <span className="im-file-name" title={name}>{name}</span>
        <span className="im-file-meta">{size || badge.label || i18n.t("文件")}</span>
      </span>
      <span className={`im-file-badge im-file-badge--${badge.tone}`} aria-hidden>
        {badge.label ? <span className="im-file-badge-ext">{badge.label.slice(0, 4)}</span> : <FileText className="h-5 w-5" />}
      </span>
    </>
  )
  if (rawUrl) {
    return (
      <a
        href={rawUrl}
        target="_blank"
        rel="noreferrer"
        // An inline (data:) file cannot open in a new tab; the browser saves it under its name instead.
        {...(rawUrl.startsWith('data:') ? { download: name } : {})}
        className="im-file-card im-file-card--link"
        title={i18n.t("打开文件")}
      >
        {inner}
      </a>
    )
  }
  return <div className="im-file-card">{inner}</div>
}

function ForwardSegment({ seg }: { seg: MessageSegment }) {
  const i18n = useI18n()
  const viewer = useContext(ForwardViewerContext)
  const d = segmentData(seg)
  const meta = useMemo(() => extractForwardMeta(d), [d])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resolvedEntries, setResolvedEntries] = useState<ForwardEntry[] | null>(null)

  const cacheKey = viewer && meta.forwardId ? `${viewer.adapter}:${viewer.endpointId}:${meta.forwardId}` : null
  const entries = meta.inlineEntries.length > 0 ? meta.inlineEntries : resolvedEntries

  const loadForwardEntries = async () => {
    if (meta.inlineEntries.length > 0) return
    if (!meta.forwardId || !viewer) {
      setError(i18n.t("当前转发消息缺少可解析的记录标识。"))
      return
    }
    if (cacheKey && viewer.cache.has(cacheKey)) {
      setResolvedEntries(viewer.cache.get(cacheKey)!)
      setError(null)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const response = await requestConsole<unknown>({
        type: 'endpoint.resolve_forward',
        adapter: viewer.adapter,
        endpointId: viewer.endpointId,
        endpointKey: viewer.endpointId,
        forwardId: meta.forwardId,
        ...(viewer.sceneType ? { sceneType: viewer.sceneType } : {}),
        ...(viewer.sceneId ? { sceneId: viewer.sceneId } : {}),
      })
      const list = normalizeForwardResponse(response)
      if (cacheKey) viewer.cache.set(cacheKey, list)
      setResolvedEntries(list)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setLoading(false)
    }
  }

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (nextOpen && meta.inlineEntries.length === 0 && resolvedEntries === null && !loading) {
      void loadForwardEntries()
    }
  }

  const displayTitle = meta.title === '聊天记录' ? i18n.t("聊天记录") : meta.title
  const displayCount = entries ? entries.length : meta.count

  return (
    <>
      <button
        type="button"
        className="im-forward-card"
        onClick={() => handleOpenChange(true)}
        aria-label={i18n.t("查看聊天记录：{0}", [displayTitle])}
      >
        <div className="im-forward-card-head">
          <MessagesSquare className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="truncate">{displayTitle}</span>
          {displayCount ? (
            <span className="im-forward-card-count">{i18n.t("{0} 条", [displayCount])}</span>
          ) : null}
        </div>
        {meta.previewLines.length > 0 ? (
          <div className="im-forward-card-preview">
            {meta.previewLines.map((line, idx) => (
              <span key={idx} className="im-forward-card-line">{line}</span>
            ))}
          </div>
        ) : (
          <div className="im-forward-card-preview">
            <span className="im-forward-card-line">{i18n.t("点击查看转发的聊天记录")}</span>
          </div>
        )}
        <div className="im-forward-card-foot">
          <span>{i18n.t("查看聊天记录")}</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
        </div>
      </button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="im-forward-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <MessagesSquare className="h-4 w-4 shrink-0" aria-hidden />
              <span className="truncate">{displayTitle}</span>
              {displayCount ? (
                <span className="text-xs font-normal text-muted-foreground">
                  ({i18n.t("{0} 条", [displayCount])})
                </span>
              ) : null}
            </DialogTitle>
            <DialogDescription className="sr-only">{i18n.t("合并转发的聊天记录详情")}</DialogDescription>
          </DialogHeader>

          {loading ? (
            <div className="im-forward-state">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
              <span>{i18n.t("正在加载聊天记录…")}</span>
            </div>
          ) : error ? (
            <div className="im-forward-state">
              <span>{i18n.t("暂时无法读取转发的聊天记录")}</span>
              <span className="text-xs opacity-80">{error}</span>
              {meta.forwardId && viewer ? (
                <Button type="button" size="sm" variant="secondary" onClick={() => void loadForwardEntries()}>
                  <RefreshCw className="h-3.5 w-3.5 mr-1" aria-hidden />
                  {i18n.t("重试")}
                </Button>
              ) : null}
            </div>
          ) : entries && entries.length > 0 ? (
            <div className="im-forward-entries">
              {entries.map((entry) => (
                <div key={entry.id} className="im-forward-entry">
                  <div className="im-forward-entry-meta">
                    <span className="im-forward-entry-sender">{entry.senderName}</span>
                    {entry.timestamp ? (
                      <time dateTime={new Date(entry.timestamp).toISOString()}>
                        {new Date(entry.timestamp).toLocaleString(i18n.locale, {
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </time>
                    ) : null}
                  </div>
                  <div className="im-message-text break-words">
                    <MessageBody content={entry.content} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="im-forward-state">
              <span>{i18n.t("这条聊天记录暂无可展示的消息")}</span>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

function CardCoverImage({ url, alt, variant = 'banner' }: { url: string; alt: string; variant?: 'banner' | 'thumb' | 'square' }) {
  const mediaProxy = useContext(MediaProxyContext)
  const thumbUrl = useMemo(() => getMediaThumbnailUrl(url), [url])
  const originalUrl = useMemo(() => getMediaOriginalUrl(url), [url])
  const preferProxy = Boolean(mediaProxy && isMixedContentUrl(url))
  const [src, setSrc] = useState<string | null>(preferProxy ? null : thumbUrl || originalUrl)
  const [triedOriginal, setTriedOriginal] = useState(thumbUrl === originalUrl)
  const [triedProxy, setTriedProxy] = useState(false)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    setHidden(false)
    setTriedProxy(false)
    setTriedOriginal(thumbUrl === originalUrl)
    if (preferProxy && mediaProxy) {
      setSrc(null)
      let cancelled = false
      void mediaProxy.proxyMedia(originalUrl, 'image').then((dataUrl) => {
        if (cancelled) return
        if (dataUrl) {
          setSrc(dataUrl)
          setTriedProxy(true)
        } else {
          setHidden(true)
        }
      })
      return () => {
        cancelled = true
      }
    }
    setSrc(thumbUrl || originalUrl)
  }, [url, thumbUrl, originalUrl, preferProxy, mediaProxy])

  if (hidden || !src) return null

  return (
    <div className={`im-share-card-cover im-share-card-cover--${variant}`}>
      <img
        src={src}
        alt={alt}
        className="im-share-card-thumb"
        referrerPolicy="no-referrer"
        onError={() => {
          if (!triedOriginal && originalUrl && originalUrl !== src) {
            setTriedOriginal(true)
            setSrc(originalUrl)
            return
          }
          if (!triedProxy && mediaProxy) {
            setTriedProxy(true)
            void mediaProxy.proxyMedia(originalUrl, 'image').then((dataUrl) => {
              if (dataUrl) setSrc(dataUrl)
              else setHidden(true)
            })
            return
          }
          setHidden(true)
        }}
      />
    </div>
  )
}

/** Only one music card plays at a time, like a chat client. */
let playingMusic: HTMLAudioElement | null = null

/** QQ-style music card: square cover with a play control, song, artist and the music service. */
function MusicCardSegment({ meta, music }: { meta: ReturnType<typeof extractCardMeta>; music: NonNullable<ReturnType<typeof extractMusicMeta>> }) {
  const i18n = useI18n()
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  const title = meta.title || i18n.t("音乐")
  const artist = music.artist || (meta.description && meta.description !== title ? meta.description : '')

  useEffect(() => {
    setPlaying(false)
    setFailed(false)
    return () => {
      const audio = audioRef.current
      audioRef.current = null
      if (!audio) return
      audio.pause()
      if (playingMusic === audio) playingMusic = null
      // Stop buffering the old song: an element without a source releases its connection.
      audio.removeAttribute('src')
      audio.load()
    }
  }, [music.audio])

  const togglePlay = () => {
    if (!music.audio) return
    let audio = audioRef.current
    if (!audio) {
      audio = new Audio()
      audio.preload = 'none'
      audio.src = music.audio
      audio.addEventListener('ended', () => setPlaying(false))
      audio.addEventListener('pause', () => setPlaying(false))
      audio.addEventListener('play', () => setPlaying(true))
      audioRef.current = audio
    }
    if (!audio.paused) { audio.pause(); return }
    if (playingMusic && playingMusic !== audio) playingMusic.pause()
    playingMusic = audio
    void audio.play().catch((error: unknown) => {
      // Pausing before the song loaded rejects the pending play(); that is not a broken song.
      if (error instanceof DOMException && error.name === 'AbortError') return
      setFailed(true)
    })
  }

  return (
    <div className={meta.url ? 'im-music-card im-music-card--link' : 'im-music-card'}>
      <div className="im-music-card-cover">
        {meta.image ? <CardCoverImage url={meta.image} alt={title} variant="square" /> : <Music className="im-music-card-glyph" aria-hidden />}
        {music.audio && !failed ? (
          <button
            type="button"
            className="im-music-card-play"
            onClick={togglePlay}
            aria-label={playing ? i18n.t("暂停 {0}", [title]) : i18n.t("播放 {0}", [title])}
            aria-pressed={playing}
          >
            {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
          </button>
        ) : null}
      </div>
      <span className="im-music-card-body">
        {meta.url ? (
          // The title link covers the whole card (::after), so the play button is never inside a link.
          <a href={meta.url} target="_blank" rel="noreferrer" className="im-music-card-title im-music-card-open">{title}</a>
        ) : (
          <span className="im-music-card-title">{title}</span>
        )}
        {artist ? <span className="im-music-card-artist">{artist}</span> : null}
        <span className="im-card-source">
          <Music className="h-3 w-3 shrink-0" aria-hidden />
          <span className="truncate">{music.platform || i18n.t("音乐分享")}</span>
        </span>
      </span>
    </div>
  )
}

function CardSegment({ seg }: { seg: MessageSegment }) {
  const i18n = useI18n()
  const d = segmentData(seg)
  const meta = useMemo(() => extractCardMeta(d), [d])
  const music = seg.type === 'music' ? extractMusicMeta(d, meta.url, true) : seg.type === 'share' ? meta.music : null
  if (music) return <MusicCardSegment meta={meta} music={music} />

  const displayTitle = meta.title || i18n.t("卡片消息")
  const source = meta.source || meta.domain || (meta.url ? i18n.t("外部链接") : '')
  // QQ link share: title on top, summary beside a small thumbnail. A card with fields keeps a banner.
  const compact = meta.fields.length === 0 && !meta.subtitle
  const inner = compact ? (
    <div className="im-share-card-body">
      <span className="im-share-card-title">{displayTitle}</span>
      {meta.description || meta.image ? (
        <div className="im-share-card-row">
          {meta.description ? <p className="im-share-card-desc">{meta.description}</p> : <span className="flex-1" />}
          {meta.image ? <CardCoverImage url={meta.image} alt={displayTitle} variant="thumb" /> : null}
        </div>
      ) : null}
      {source ? (
        <div className="im-share-card-foot">
          <span className="im-card-source">
            <LinkIcon className="h-3 w-3 shrink-0" aria-hidden />
            <span className="truncate">{source}</span>
          </span>
        </div>
      ) : null}
    </div>
  ) : (
    <>
      {meta.image ? <CardCoverImage url={meta.image} alt={displayTitle} /> : null}
      <div className="im-share-card-body">
        <div className="im-share-card-head">
          <span className="im-share-card-title">{displayTitle}</span>
          {meta.url ? <ExternalLink className="h-3.5 w-3.5 shrink-0 im-share-card-ext" aria-hidden /> : null}
        </div>
        {meta.subtitle ? <div className="im-share-card-subtitle">{meta.subtitle}</div> : null}
        {meta.description ? <p className="im-share-card-desc">{meta.description}</p> : null}
        {meta.fields.length > 0 ? (
          <dl className="im-share-card-fields">
            {meta.fields.map((field, idx) => (
              <div key={idx} className="im-share-card-field">
                {field.label ? <dt>{field.label}</dt> : null}
                {field.value ? <dd>{field.value}</dd> : null}
              </div>
            ))}
          </dl>
        ) : null}
        {source ? (
          <div className="im-share-card-foot">
            <span className="im-card-source"><span className="truncate">{source}</span></span>
          </div>
        ) : null}
      </div>
    </>
  )

  const className = compact ? 'im-share-card im-share-card--compact' : 'im-share-card'
  if (meta.url) {
    return (
      <a href={meta.url} target="_blank" rel="noreferrer" className={`${className} im-share-card--link`}>
        {inner}
      </a>
    )
  }

  return <div className={className}>{inner}</div>
}

const DICE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'] as const
const RPS_FACES = ['✊', '✌️', '✋'] as const

/** Dice and rock-paper-scissors: the thrown face, large, like the platform's own animation ends. */
function GameSegment({ seg }: { seg: MessageSegment }) {
  const i18n = useI18n()
  const result = Number(segmentData(seg).result)
  const isDice = seg.type === 'dice'
  const faces: readonly string[] = isDice ? DICE_FACES : RPS_FACES
  const face = Number.isInteger(result) && result >= 1 && result <= faces.length ? faces[result - 1] : isDice ? '🎲' : '✊'
  const label = isDice
    ? (Number.isInteger(result) && result >= 1 && result <= 6 ? i18n.t("骰子：{0} 点", [result]) : i18n.t("骰子"))
    : i18n.t("猜拳")
  return <span className={isDice ? 'im-game-face im-game-face--dice' : 'im-game-face'} role="img" aria-label={label} title={label}>{face}</span>
}

function ButtonGroupSegment({ rows }: { rows: NormalizedButton[][] }) {
  const i18n = useI18n()
  const actionCtx = useContext(ButtonActionContext)
  const [triggeredKey, setTriggeredKey] = useState<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  if (!rows.length) return null

  const handleActionClick = (btn: NormalizedButton, key: string) => {
    if (btn.disabled) return
    setTriggeredKey(key)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      setTriggeredKey((prev) => (prev === key ? null : prev))
    }, 1600)
    if (actionCtx?.onButtonClick) {
      try {
        void Promise.resolve(actionCtx.onButtonClick(btn)).catch(() => {})
      } catch {
        // Never allow an interactive button callback to crash the message view.
      }
    }
  }

  return (
    <div className="im-button-group" role="group" aria-label={i18n.t("交互按钮")}>
      {rows.map((row, rowIdx) => (
        <div key={rowIdx} className="im-button-row">
          {row.map((btn, colIdx) => {
            const btnKey = `${rowIdx}-${colIdx}-${btn.id}`
            const variantClass = `im-action-btn im-action-btn--${btn.variant}`
            if (btn.url && !btn.disabled) {
              return (
                <a
                  key={btnKey}
                  href={btn.url}
                  target="_blank"
                  rel="noreferrer"
                  className={variantClass}
                  data-variant={btn.variant}
                >
                  <span className="im-action-btn-label">{btn.label}</span>
                  <ExternalLink className="im-action-btn-icon" aria-hidden />
                </a>
              )
            }
            const isTriggered = triggeredKey === btnKey
            return (
              <button
                key={btnKey}
                type="button"
                disabled={btn.disabled}
                className={isTriggered ? `${variantClass} is-triggered` : variantClass}
                data-variant={btn.variant}
                data-triggered={isTriggered ? 'true' : undefined}
                title={
                  isTriggered
                    ? i18n.t("已点击")
                    : btn.callbackData && btn.callbackData !== btn.label
                      ? btn.callbackData
                      : undefined
                }
                onClick={() => handleActionClick(btn, btnKey)}
              >
                <span className="im-action-btn-label">{btn.label}</span>
                {isTriggered ? (
                  <Check className="im-action-btn-icon im-action-btn-icon--done" aria-hidden />
                ) : btn.url ? (
                  <ExternalLink className="im-action-btn-icon" aria-hidden />
                ) : btn.callbackData ? (
                  <span className="im-action-btn-dot" aria-hidden />
                ) : null}
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function QuoteThumbnail({ url, alt }: { url: string; alt: string }) {
  const mediaProxy = useContext(MediaProxyContext)
  const preferProxy = Boolean(mediaProxy && isMixedContentUrl(url))
  const [src, setSrc] = useState<string | null>(preferProxy ? null : url)
  const [triedProxy, setTriedProxy] = useState(false)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    setHidden(false)
    setTriedProxy(false)
    if (preferProxy && mediaProxy) {
      setSrc(null)
      let cancelled = false
      void mediaProxy.proxyMedia(url, 'image').then((dataUrl) => {
        if (cancelled) return
        if (dataUrl) {
          setSrc(dataUrl)
          setTriedProxy(true)
        } else {
          setHidden(true)
        }
      })
      return () => {
        cancelled = true
      }
    }
    setSrc(url)
  }, [url, preferProxy, mediaProxy])

  if (hidden || !src) return null

  return (
    <span className="im-reference-thumb-wrap" aria-hidden>
      <img
        src={src}
        alt={alt}
        className="im-reference-thumb"
        referrerPolicy="no-referrer"
        onError={() => {
          if (!triedProxy && mediaProxy) {
            setTriedProxy(true)
            void mediaProxy.proxyMedia(url, 'image').then((dataUrl) => {
              if (dataUrl) setSrc(dataUrl)
              else setHidden(true)
            })
            return
          }
          setHidden(true)
        }}
      />
    </span>
  )
}

function ReferenceSegment({ seg, kind }: { seg: MessageSegment; kind: 'quote' | 'forward' }) {
  const i18n = useI18n()
  const replyCtx = useContext(ReplyContext)
  if (kind === 'forward') return <ForwardSegment seg={seg} />
  const d = segmentData(seg)
  const resolved = replyCtx
    ? replyCtx.resolveReply(d, i18n.locale)
    : resolveReplyReference(d, undefined, i18n.locale, (content) => messageContentSummary(content, 80, i18n.locale))

  const canJump = Boolean(resolved.found && resolved.messageId && replyCtx?.onJumpToMessage)
  const unloaded = Boolean(!resolved.found && resolved.messageId)

  const inner = (
    <>
      <span className="im-reference-main">
        <span className="im-reference-head">
          <Quote className="im-reference-icon" aria-hidden />
          <span className="im-reference-title">{resolved.senderName}</span>
          {unloaded ? (
            <span className="im-reference-unloaded-hint">{i18n.t("原消息在更早记录中")}</span>
          ) : null}
        </span>
        <span className="im-reference-summary">{resolved.summary}</span>
      </span>
      {resolved.thumbnailUrl ? (
        <QuoteThumbnail url={resolved.thumbnailUrl} alt={resolved.senderName} />
      ) : null}
    </>
  )

  if (canJump) {
    return (
      <button
        type="button"
        className="im-reference-card im-reference-card--clickable"
        onClick={() => replyCtx?.onJumpToMessage?.(resolved.messageId!)}
        title={i18n.t("跳转到原消息")}
        aria-label={i18n.t("跳转到引用消息：{0}", [resolved.senderName])}
      >
        {inner}
      </button>
    )
  }

  return (
    <div
      className={unloaded ? 'im-reference-card im-reference-card--unloaded' : 'im-reference-card'}
      title={unloaded ? i18n.t("原消息在更早记录中") : undefined}
    >
      {inner}
    </div>
  )
}

function UnknownSegment({ seg }: { seg: MessageSegment }) {
  const i18n = useI18n()
  return (
    <details className="im-unknown-segment">
      <summary>
        <Braces className="h-3.5 w-3.5" />
        {i18n.t("未识别消息类型：")}{seg.type}
      </summary>
      <pre>{JSON.stringify(seg.data ?? {}, null, 2)}</pre>
    </details>
  )
}

function FaceSegment({ seg }: { seg: MessageSegment }) {
  const i18n = useI18n()
  const d = segmentData(seg)
  const id = String(d.id ?? d.faceId ?? '').trim()
  const rawLabel = String(d.name ?? d.text ?? id).trim()
  const fallbackText = rawLabel
    ? (rawLabel.startsWith('[') && rawLabel.endsWith(']') ? rawLabel : `[${rawLabel}]`)
    : `[${i18n.t("表情")}]`
  const urls = useMemo(
    () =>
      id
        ? [
            `https://face.viki.moe/apng/${id}.png`,
            `https://face.viki.moe/png/${id}.png`,
            `https://face.viki.moe/gif/${id}.gif`,
          ]
        : [],
    [id],
  )
  const [urlIndex, setUrlIndex] = useState(0)

  useEffect(() => {
    setUrlIndex(0)
  }, [id])

  if (!id || urlIndex >= urls.length) {
    return <span className="im-face-fallback">{fallbackText}</span>
  }

  return (
    <img
      src={urls[urlIndex]}
      alt={rawLabel ? i18n.t("表情 {0}", [rawLabel]) : i18n.t("表情")}
      className="im-face-image"
      referrerPolicy="no-referrer"
      onError={() => setUrlIndex((idx) => idx + 1)}
    />
  )
}

function MessageSegmentView({ seg, index }: { seg: MessageSegment; index: number }) {
  const i18n = useI18n()
  const memberNameMap = useContext(MemberNameContext)
  const d = segmentData(seg)

  if (seg.type === 'text' && d.text != null) {
    return <TextContent text={String(d.text)} />
  }

  if ((seg.type === 'markdown' || seg.type === 'md') && (d.text != null || d.content != null)) {
    return <MarkdownContent text={String(d.text ?? d.content ?? '')} />
  }

  if (seg.type === 'mention' || seg.type === 'at') {
    const target = stringifyValue(d.target ?? d.qq ?? d.id)
    const isAll = target === 'all' || d.all === true
    const explicitName = stringifyValue(d.name ?? d.nickname ?? d.label)
    const display = isAll
      ? i18n.t("全体成员")
      : resolveMentionName(target, explicitName, memberNameMap)
    return (
      <span
        className={isAll ? 'im-at im-at--all font-medium' : 'im-at font-medium'}
        title={isAll ? undefined : (target || undefined)}
      >
        @{display}
      </span>
    )
  }

  if (seg.type === 'face' || seg.type === 'emoji') {
    return <FaceSegment seg={seg} />
  }

  // A media segment history kept without its media (#1250) was never stored: say so instead of a broken
  // or empty preview. A segment that still names a source keeps the media views and their own fallbacks.
  const mediaKind = historyMediaKind(seg.type)
  if (mediaKind && isUnsavedHistoryMedia(seg.type, d)) {
    return <MediaFallback label={unsavedHistoryMediaLabel(mediaKind, message => i18n.t(message))} detail={stringifyValue(d.alt || d.name) || undefined} />
  }

  if (seg.type === 'image') return <ImageSegment seg={seg} />
  if (seg.type === 'video') return <VideoSegment seg={seg} />
  if (seg.type === 'audio' || seg.type === 'record' || seg.type === 'voice') return <AudioSegment seg={seg} />
  if (seg.type === 'file') return <FileSegment seg={seg} />
  if (seg.type === 'quote' || seg.type === 'reply') return <ReferenceSegment seg={seg} kind="quote" />
  if (seg.type === 'forward' || seg.type === 'node') return <ReferenceSegment seg={seg} kind="forward" />
  if (seg.type === 'share' || seg.type === 'card' || seg.type === 'music') return <CardSegment seg={seg} />
  if (isButtonSegmentType(seg.type)) {
    const rows = extractButtonRows(seg)
    return rows.length > 0 ? <ButtonGroupSegment rows={rows} /> : null
  }
  if (seg.type === 'link') {
    const url = safeExternalUrl(d.url ?? d.href)
    const title = stringifyValue(d.title ?? d.text ?? d.url ?? d.href)
    const domain = urlDomain(url)
    const inner = (
      <>
        <span className="im-link-card-icon"><LinkIcon className="h-4 w-4" aria-hidden /></span>
        <span className="im-link-card-text">
          <span className="im-link-card-title">{title}</span>
          {domain && domain !== title ? <span className="im-link-card-domain">{domain}</span> : null}
        </span>
        {url ? <ExternalLink className="h-3.5 w-3.5 shrink-0 im-link-card-ext" aria-hidden /> : null}
      </>
    )
    return url
      ? <a href={url} target="_blank" rel="noreferrer" className="im-link-card">{inner}</a>
      : <span className="im-link-card">{inner}</span>
  }
  if (seg.type === 'dice' || seg.type === 'rps') return <GameSegment seg={seg} />
  if ((seg.type === 'qrcode' || seg.type === 'tts') && d.text != null) return <TextContent text={String(d.text)} />

  return <UnknownSegment seg={{ ...seg, data: { ...d, _index: index } }} />
}

export function messageContentSummary(content: ReceivedMessage['content'], maxLength = 80, locale: 'zh-CN' | 'en' = 'zh-CN'): string {
  const parts = content.map((seg) => {
    const d = segmentData(seg)
    if (seg.type === 'text') return stringifyValue(d.text)
    if (seg.type === 'markdown' || seg.type === 'md') return stringifyValue(d.text ?? d.content)
    if (seg.type === 'mention' || seg.type === 'at') {
      const target = stringifyValue(d.target ?? d.qq ?? d.id)
      const isAll = target === 'all' || d.all === true
      const display = isAll ? translate(locale, "全体成员") : (stringifyValue(d.name ?? d.nickname ?? d.label) || target)
      return `@${display}`
    }
    if (seg.type === 'face' || seg.type === 'emoji') return translate(locale, "[表情]")
    if (seg.type === 'image') return translate(locale, "[图片]")
    if (seg.type === 'video') return translate(locale, "[视频]")
    if (seg.type === 'audio' || seg.type === 'record' || seg.type === 'voice') return translate(locale, "[语音]")
    if (seg.type === 'file') return translate(locale, "[文件] {0}", [stringifyValue(d.name ?? d.filename)])
    if (seg.type === 'share' || seg.type === 'card' || seg.type === 'music') {
      const meta = extractCardMeta(d)
      const music = seg.type === 'music' ? extractMusicMeta(d, meta.url, true) : seg.type === 'share' ? meta.music : null
      if (music) {
        const song = [meta.title, music.artist].filter(Boolean).join(' - ')
        return song ? translate(locale, "[音乐] {0}", [song]) : translate(locale, "[音乐]")
      }
      const title = stringifyValue(d.title ?? d.name ?? d.heading)
      return title ? translate(locale, "[卡片] {0}", [title]) : translate(locale, "[卡片]")
    }
    if (seg.type === 'link') {
      const title = stringifyValue(d.title ?? d.text ?? d.url ?? d.href)
      return title ? translate(locale, "[链接] {0}", [title]) : translate(locale, "[链接]")
    }
    if (seg.type === 'dice') return translate(locale, "[骰子]")
    if (seg.type === 'rps') return translate(locale, "[猜拳]")
    if ((seg.type === 'qrcode' || seg.type === 'tts') && d.text != null) return stringifyValue(d.text)
    if (isButtonSegmentType(seg.type)) return summarizeButtonSegment(seg, locale)
    if (seg.type === 'quote' || seg.type === 'reply') return translate(locale, "[引用] {0}", [stringifyValue(d.summary ?? d.text)])
    if (seg.type === 'forward' || seg.type === 'node') return translate(locale, "[转发消息]")
    return `[${seg.type}]`
  })
  const text = parts.join(' ').replace(/\s+/g, ' ').trim()
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text
}

/**
 * The message as the text 「复制」 puts on the clipboard: text and markdown keep their own line
 * breaks and spacing, the quoted message is left out (QQ copies the reply only), and every other
 * segment becomes its summary placeholder ([图片], @名字 …).
 */
export function messageCopyText(content: ReceivedMessage['content'], locale: 'zh-CN' | 'en' = 'zh-CN'): string {
  return content.map((seg) => {
    const d = segmentData(seg)
    if (seg.type === 'quote' || seg.type === 'reply') return ''
    if (seg.type === 'text') return stringifyValue(d.text)
    if (seg.type === 'markdown' || seg.type === 'md') return stringifyValue(d.text ?? d.content)
    return messageContentSummary([seg], Number.MAX_SAFE_INTEGER, locale)
  }).join('').trim()
}

const COPY_MEDIA_TYPES: Readonly<Record<string, 'image' | 'video' | 'audio'>> = { image: 'image', video: 'video', audio: 'audio', record: 'audio', voice: 'audio' }

/** The pictures / videos / voices of a message that 「复制」 can paste back (fetchable addresses only). */
export function messageCopyMedia(content: ReceivedMessage['content']): Array<{ type: 'image' | 'video' | 'audio'; url: string; name: string }> {
  const out: Array<{ type: 'image' | 'video' | 'audio'; url: string; name: string }> = []
  for (const seg of content) {
    const type = COPY_MEDIA_TYPES[seg.type]
    if (!type) continue
    const d = segmentData(seg)
    const raw = stringifyValue(pickMessageMediaRaw(d, pickMediaRawUrl)).trim()
    if (!/^(?:https?:\/\/|data:)/iu.test(raw)) continue
    out.push({ type, url: raw, name: stringifyValue(d.name ?? d.filename) || type })
  }
  return out
}

/** 「复制」 text without the media placeholders (the media are pasted back as attachments). */
export function messageCopyTextWithoutMedia(content: ReceivedMessage['content'], locale: 'zh-CN' | 'en' = 'zh-CN'): string {
  return messageCopyText(content.filter((seg) => !COPY_MEDIA_TYPES[seg.type]), locale)
}

function isInlineSegment(seg: MessageSegment): boolean {
  const d = segmentData(seg)
  if (seg.type === 'text') return d.text != null
  return seg.type === 'mention' || seg.type === 'at' || seg.type === 'face' || seg.type === 'emoji' || seg.type === 'dice' || seg.type === 'rps'
}

export function MessageBody({ content }: { content: ReceivedMessage['content'] }) {
  const nodes: ReactElement[] = []
  let inlineBuffer: Array<{ seg: MessageSegment; index: number }> = []
  let buttonBuffer: { firstIndex: number; buttons: NormalizedButton[] } | null = null

  const flushInline = () => {
    if (inlineBuffer.length === 0) return
    const firstIndex = inlineBuffer[0].index
    nodes.push(
      <div key={`inline-${firstIndex}`} className="im-inline-run">
        {inlineBuffer.map(({ seg, index }) => (
          <MessageSegmentView key={`${seg.type}-${index}`} seg={seg} index={index} />
        ))}
      </div>,
    )
    inlineBuffer = []
  }

  const flushButtons = () => {
    if (!buttonBuffer || buttonBuffer.buttons.length === 0) {
      buttonBuffer = null
      return
    }
    nodes.push(
      <ButtonGroupSegment key={`buttons-${buttonBuffer.firstIndex}`} rows={[buttonBuffer.buttons]} />,
    )
    buttonBuffer = null
  }

  content.forEach((seg, index) => {
    if (seg.type === 'button') {
      flushInline()
      const extracted = extractButtonRows(seg).flat()
      if (extracted.length > 0) {
        if (!buttonBuffer) {
          buttonBuffer = { firstIndex: index, buttons: [...extracted] }
        } else {
          buttonBuffer.buttons.push(...extracted)
        }
      }
      return
    }
    flushButtons()
    if (isInlineSegment(seg)) {
      inlineBuffer.push({ seg, index })
    } else {
      flushInline()
      nodes.push(<MessageSegmentView key={`${seg.type}-${index}`} seg={seg} index={index} />)
    }
  })
  flushButtons()
  flushInline()

  return <div className="im-segment-list">{nodes}</div>
}
