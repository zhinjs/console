import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '../i18n'
import { StatusState } from '../components/StatusState'
import { useToast } from '../components/toast'
import { useHeldWrite } from '../pages/access/use-held-write'
import type { ChatWriteCheck } from './chat-write-outcome.mjs'

interface Hold<Plan> { readonly plan: Plan; readonly error: unknown; readonly text?: string }

/**
 * One kind of chat-people write whose outcome is unknown. While held, the page keeps such writes
 * disabled and shows `notice`, whose 「核对当前状态」 runs `check`: a read, never the write again.
 * The hold outlives the page (it belongs to this Host and user).
 */
export function useChatWriteHold<Plan extends object>(page: string, { check, onSettled }: {
  check: (plan: Plan) => Promise<ChatWriteCheck>
  /** Re-reads what the write may have changed. */
  onSettled: () => void
}): { held: boolean; hold: (plan: Plan, error: unknown) => void; notice: ReactNode } {
  const i18n = useI18n()
  const toast = useToast()
  const [value, setValue] = useHeldWrite<Hold<Plan>>(page)
  const [checking, setChecking] = useState(false)
  const noticeRef = useRef<HTMLDivElement>(null)
  const [focusNotice, setFocusNotice] = useState(false)
  // The dialog or button that sent the write is gone or disabled: keep the keyboard position here.
  useEffect(() => {
    if (!focusNotice) return
    const timer = setTimeout(() => { noticeRef.current?.focus(); setFocusNotice(false) })
    return () => clearTimeout(timer)
  }, [focusNotice])
  const verify = async () => {
    if (!value || checking) return
    setChecking(true)
    try {
      const result = await check(value.plan)
      // Applies only to the hold it started from.
      if (!result.settled) setValue(current => current === value ? { ...value, text: result.text } : current)
      else {
        setValue(current => current === value ? null : current)
        toast.info(result.text)
        onSettled()
      }
    } catch {
      setValue(current => current === value ? { ...value, text: i18n.t('核对失败：没有读到最新状态，请稍后再核对。') } : current)
    } finally {
      setChecking(false)
    }
  }
  return {
    held: value !== null,
    hold: (plan, error) => { setValue({ plan, error }); setFocusNotice(true) },
    notice: value ? (
      <div ref={noticeRef} tabIndex={-1}>
        <StatusState compact kind="unknown" error={value.error} onVerify={() => { void verify() }}
          description={value.text ?? i18n.t('请求已发出，但没有收到可信的答复，修改可能已经生效。请先核对，不要直接重新操作。')} />
      </div>
    ) : null,
  }
}
