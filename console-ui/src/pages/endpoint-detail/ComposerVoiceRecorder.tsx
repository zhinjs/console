import { useEffect, useRef, useState } from 'react'
import { Check, Mic, X } from 'lucide-react'
import { Button } from '@zhin.js/console-ui'
import { useI18n } from '../../i18n'
import { useToast } from '../../components/toast'
import { formatRecordingDuration, isAttachmentTooLarge } from './rich-segments-model.mjs'

function isVoiceRecordingSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    typeof MediaRecorder !== 'undefined'
  )
}

function pickAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm'
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ]
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime
  }
  return ''
}

function extensionForAudioMime(mime: string): string {
  if (mime.includes('ogg')) return 'ogg'
  if (mime.includes('mp4')) return 'm4a'
  return 'webm'
}

export function ComposerVoiceRecorder({
  disabled = false,
  onRecorded,
}: {
  disabled?: boolean
  onRecorded: (audio: { url: string; name: string; size?: number }) => void
}) {
  const i18n = useI18n()
  const toast = useToast()
  const supported = isVoiceRecordingSupported()
  const [recording, setRecording] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const timerRef = useRef<number | null>(null)
  const cancelledRef = useRef(false)

  const cleanup = () => {
    if (timerRef.current != null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop()
      streamRef.current = null
    }
    recorderRef.current = null
    chunksRef.current = []
    setRecording(false)
    setElapsed(0)
  }

  useEffect(() => {
    return () => {
      cancelledRef.current = true
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop()
        } catch {
          /* ignore */
        }
      }
      cleanup()
    }
  }, [])

  if (!supported) return null

  const startRecording = async () => {
    if (disabled || recording) return
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const preferredMime = pickAudioMimeType()
      const recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream)
      streamRef.current = stream
      recorderRef.current = recorder
      chunksRef.current = []
      cancelledRef.current = false

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data)
      }

      recorder.onstop = () => {
        const wasCancelled = cancelledRef.current
        const chunks = chunksRef.current
        const mime = recorder.mimeType || preferredMime || 'audio/webm'
        cleanup()
        if (wasCancelled || chunks.length === 0) return

        const blob = new Blob(chunks, { type: mime })
        if (isAttachmentTooLarge(blob)) {
          toast.error(i18n.t('附件大小不能超过 25 MB'))
          return
        }
        const reader = new FileReader()
        reader.onload = () => {
          const dataUrl = String(reader.result || '')
          if (!dataUrl) return
          const ext = extensionForAudioMime(mime)
          onRecorded({
            url: dataUrl,
            name: `${i18n.t('语音录制')}-${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.${ext}`,
            size: blob.size,
          })
        }
        reader.readAsDataURL(blob)
      }

      recorder.onerror = () => {
        cancelledRef.current = true
        cleanup()
        toast.error(i18n.t('语音录制失败，请重试'))
      }

      recorder.start()
      setRecording(true)
      setElapsed(0)
      timerRef.current = window.setInterval(() => {
        setElapsed((sec) => sec + 1)
      }, 1000)
    } catch {
      cleanup()
      toast.error(i18n.t('无法访问麦克风，请检查浏览器权限'))
    }
  }

  const stopAndAttach = () => {
    cancelledRef.current = false
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    } else {
      cleanup()
    }
  }

  const cancelRecording = () => {
    cancelledRef.current = true
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    } else {
      cleanup()
    }
  }

  if (recording) {
    return (
      <div className="im-voice-recorder" role="status" aria-live="polite">
        <span className="im-voice-recorder-dot" aria-hidden />
        <span className="im-voice-recorder-time">{formatRecordingDuration(elapsed)}</span>
        <button
          type="button"
          className="im-voice-recorder-btn im-voice-recorder-btn--confirm"
          onClick={stopAndAttach}
          aria-label={i18n.t('完成录音并添加附件')}
          title={i18n.t('完成录音并添加附件')}
        >
          <Check className="h-3.5 w-3.5" aria-hidden />
        </button>
        <button
          type="button"
          className="im-voice-recorder-btn"
          onClick={cancelRecording}
          aria-label={i18n.t('取消录音')}
          title={i18n.t('取消录音')}
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
    )
  }

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className="im-tool-button h-8 px-2 text-xs"
      disabled={disabled}
      onClick={() => void startRecording()}
      aria-label={i18n.t('录制语音')}
      title={i18n.t('录制语音')}
    >
      <Mic className="h-3.5 w-3.5 mr-1" aria-hidden />
      <span className="im-tool-label">{i18n.t('语音')}</span>
    </Button>
  )
}
