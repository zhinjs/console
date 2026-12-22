import { useI18n } from '../i18n'
import { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { X, CheckCircle, AlertCircle, Info, AlertTriangle } from 'lucide-react'
import { appendToast, toastDuration } from './toast-policy.mjs'
import './toast.css'

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface Toast {
  id: string
  title?: string
  description: string
  variant?: 'default' | 'success' | 'error' | 'warning' | 'info'
  /** Zero keeps a notification visible until dismissed or replaced by newer feedback. */
  duration?: number
  action?: ToastAction
}

interface ToastContextValue {
  toast: (opts: Omit<Toast, 'id'>) => void
  success: (description: string, title?: string) => void
  error: (description: string, title?: string) => void
  warning: (description: string, title?: string) => void
  info: (description: string, title?: string) => void
}

type PauseReason = 'pointer' | 'focus'
interface ToastTimer { remaining: number; startedAt: number; pausedBy: Set<PauseReason>; timeout?: ReturnType<typeof setTimeout> }

const ToastContext = createContext<ToastContextValue | null>(null)
const VARIANT_ICONS = { default: Info, success: CheckCircle, error: AlertCircle, warning: AlertTriangle, info: Info }

/** Exit length of a notice: the library's --console-motion-exit (no wait when the viewer reduces motion). */
function exitDuration(): number {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return 0
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 0
  const value = getComputedStyle(document.documentElement).getPropertyValue('--console-motion-exit').trim()
  const parsed = Number.parseFloat(value)
  if (!Number.isFinite(parsed)) return 0
  return value.endsWith('ms') ? parsed : value.endsWith('s') ? parsed * 1000 : parsed
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const i18n = useI18n()
  const [toasts, setToasts] = useState<Toast[]>([])
  const counterRef = useRef(0)
  const timers = useRef(new Map<string, ToastTimer>())
  // Toasts playing their exit animation: still rendered, no longer interactive.
  const [closing, setClosing] = useState<ReadonlySet<string>>(() => new Set())
  const exits = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  const drop = useCallback((id: string) => {
    exits.current.delete(id)
    setToasts(previous => previous.filter(toast => toast.id !== id))
    setClosing(previous => { if (!previous.has(id)) return previous; const next = new Set(previous); next.delete(id); return next })
  }, [])

  const remove = useCallback((id: string) => {
    clearTimeout(timers.current.get(id)?.timeout)
    timers.current.delete(id)
    if (exits.current.has(id)) return
    const duration = exitDuration()
    if (duration <= 0) { drop(id); return }
    setClosing(previous => new Set(previous).add(id))
    exits.current.set(id, setTimeout(() => drop(id), duration))
  }, [drop])

  const resume = useCallback((id: string, reason?: PauseReason) => {
    const timer = timers.current.get(id)
    if (!timer) return
    if (reason) timer.pausedBy.delete(reason)
    if (timer.pausedBy.size > 0 || timer.timeout !== undefined) return
    timer.startedAt = Date.now()
    timer.timeout = setTimeout(() => remove(id), timer.remaining)
  }, [remove])

  const pause = useCallback((id: string, reason: PauseReason) => {
    const timer = timers.current.get(id)
    if (!timer) return
    timer.pausedBy.add(reason)
    if (timer.timeout === undefined) return
    clearTimeout(timer.timeout)
    timer.timeout = undefined
    timer.remaining = Math.max(0, timer.remaining - (Date.now() - timer.startedAt))
  }, [])

  const toast = useCallback((opts: Omit<Toast, 'id'>) => {
    const id = `toast-${++counterRef.current}`
    const notification: Toast = { ...opts, id, variant: opts.variant ?? 'default', duration: toastDuration(opts.variant, opts.duration) }
    setToasts(previous => appendToast(previous, notification))
    if (notification.duration && notification.duration > 0) {
      timers.current.set(id, { remaining: notification.duration, startedAt: 0, pausedBy: new Set() })
      resume(id)
    }
    return id
  }, [resume])

  useEffect(() => {
    const visible = new Set(toasts.map(toast => toast.id))
    for (const [id, timer] of timers.current) if (!visible.has(id)) {
      clearTimeout(timer.timeout)
      timers.current.delete(id)
    }
  }, [toasts])

  useEffect(() => {
    const reset = () => {
      for (const timer of timers.current.values()) clearTimeout(timer.timeout)
      timers.current.clear()
      for (const exit of exits.current.values()) clearTimeout(exit)
      exits.current.clear()
      setClosing(new Set())
      setToasts([])
    }
    window.addEventListener('zhin:auth-required', reset)
    window.addEventListener('zhin:api-base-changed', reset)
    const ownedTimers = timers.current, ownedExits = exits.current
    return () => {
      window.removeEventListener('zhin:auth-required', reset)
      window.removeEventListener('zhin:api-base-changed', reset)
      for (const timer of ownedTimers.values()) clearTimeout(timer.timeout)
      ownedTimers.clear()
      for (const exit of ownedExits.values()) clearTimeout(exit)
      ownedExits.clear()
    }
  }, [])

  const success = useCallback((description: string, title?: string) => { toast({ description, title, variant: 'success' }) }, [toast])
  const error = useCallback((description: string, title?: string) => { toast({ description, title, variant: 'error' }) }, [toast])
  const warning = useCallback((description: string, title?: string) => { toast({ description, title, variant: 'warning' }) }, [toast])
  const info = useCallback((description: string, title?: string) => { toast({ description, title, variant: 'info' }) }, [toast])

  // Kept while notices come and go: every component that can show one reads this value.
  const value = useMemo(() => ({ toast, success, error, warning, info }), [toast, success, error, warning, info])
  return <ToastContext.Provider value={value}>
    {children}
    <div className="console-notice-stack">
      {toasts.map(notification => {
        const variant = notification.variant ?? 'default'
        const Icon = VARIANT_ICONS[variant]
        return <div key={notification.id} className={`console-notice console-notice-${variant}`}
          data-state={closing.has(notification.id) ? 'closing' : 'open'}
          role={variant === 'error' ? 'alert' : 'status'} aria-atomic="true"
          onMouseEnter={() => pause(notification.id, 'pointer')} onMouseLeave={() => resume(notification.id, 'pointer')}
          onFocusCapture={() => pause(notification.id, 'focus')} onBlurCapture={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) resume(notification.id, 'focus')
          }}>
          <span className="console-notice-icon" aria-hidden="true"><Icon /></span>
          <div className="console-notice-copy">
            {notification.title && <strong>{notification.title}</strong>}
            <p>{notification.description}</p>
            {notification.action && (
              <button
                type="button"
                className="console-notice-action"
                onClick={() => {
                  notification.action?.onClick()
                  remove(notification.id)
                }}
              >
                {notification.action.label}
              </button>
            )}
          </div>
          <button type="button" className="console-notice-close" onClick={() => remove(notification.id)} aria-label={i18n.t('关闭通知')}><X /></button>
        </div>
      })}
    </div>
  </ToastContext.Provider>
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast must be used within ToastProvider')
  return context
}
