import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '../i18n'
import { StatusState } from '../components/StatusState'
import { useToast } from '../components/toast'
import { useHeldWrite } from '../pages/access/use-held-write'
import { chatWriteUnknown, type ChatWriteCheck } from './chat-write-outcome.mjs'

/** `sending`: the request is on its way; else its outcome is unknown. */
type Hold<Plan> = { readonly sending: true } | { readonly sending: false; readonly plan: Plan; readonly error: unknown; readonly text?: string }
type Unsent<Plan> = Plan extends unknown ? Omit<Plan, 'since'> : never

/** Sends the write once. False: it may have been applied (now held). Throws when it was refused. */
export type ChatWriteSend<Plan> = (plan: Unsent<Plan>, write: () => Promise<unknown>) => Promise<boolean>

/**
 * One kind of chat-people write: one at a time, and locked while its outcome is unknown. Then the page
 * shows `notice`, whose 「核对当前状态」 runs `check`: a read, never the write again. The lock outlives
 * the page (it belongs to this Host and user), also while the request is on its way.
 */
export function useChatWriteHold<Plan extends { readonly since: number }>(page: string, { check, onSettled }: {
  check: (plan: Plan) => Promise<ChatWriteCheck>
  /** Re-reads what the write may have changed: after every write, whatever came of it, and after a check. */
  onSettled: () => void
}): {
  held: boolean
  send: ChatWriteSend<Plan>
  notice: ReactNode
} {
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
  const sending = value?.sending === true
  const wasSending = useRef(false)
  const settledRef = useRef(onSettled)
  settledRef.current = onSettled
  useEffect(() => {
    if (wasSending.current && !sending) settledRef.current()
    wasSending.current = sending
  }, [sending])
  const send = async (plan: Unsent<Plan>, write: () => Promise<unknown>) => {
    const marker: Hold<Plan> = { sending: true }
    let mine = false
    setValue(current => { if (current) return current; mine = true; return marker })
    // Another one is on its way or unknown (its buttons are disabled): nothing is sent.
    if (!mine) return false
    try {
      await write()
      setValue(null)
      return true
    } catch (error) {
      if (!chatWriteUnknown(error)) { setValue(null); throw error }
      setValue({ sending: false, plan: { ...plan, since: Date.now() } as unknown as Plan, error })
      setFocusNotice(true)
      return false
    }
  }
  const verify = async () => {
    if (!value || value.sending || checking) return
    setChecking(true)
    try {
      const result = await check(value.plan)
      // Applies only to the hold it started from.
      if (!result.settled) setValue(current => current === value ? { ...value, text: result.text } : current)
      else {
        setValue(current => current === value ? null : current)
        // Roles left behind show nowhere else on the page: that notice stays until it is dismissed.
        if (result.incomplete) toast.toast({ description: result.text, variant: 'warning', duration: 0 })
        else toast.info(result.text)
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
    send,
    notice: value && !value.sending ? (
      <div ref={noticeRef} tabIndex={-1}>
        <StatusState compact kind="unknown" error={value.error} onVerify={() => { void verify() }}
          description={value.text ?? i18n.t('请求已发出，但没有收到可信的答复，修改可能已经生效。请先核对，不要直接重新操作。')} />
      </div>
    ) : null,
  }
}
