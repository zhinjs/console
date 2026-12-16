import { useState } from 'react'
import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input } from '@zhin.js/console-ui'
import { useI18n } from '../../i18n'
import { DEFAULT_REACTIONS, type ReactionOption } from './message-actions-model.mjs'

/**
 * 回应: the platform's reaction vocabulary (QQ face ids carry labels and are drawn as the QQ face),
 * or, where it declares none, common emoji plus a field for any other.
 */
export function ReactionPickerDialog({ open, onOpenChange, options, qqFaces = false, onPick }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** From the Host (`kinds[kind].reaction.emojis`); empty = any emoji. */
  options: readonly ReactionOption[]
  /** Values are QQ face ids: show the face picture with the label as its name. */
  qqFaces?: boolean
  onPick: (value: string) => void
}) {
  const i18n = useI18n()
  const [custom, setCustom] = useState('')
  const free = options.length === 0
  const shown = free ? DEFAULT_REACTIONS : options
  const pick = (value: string) => {
    const trimmed = value.trim()
    if (!trimmed) return
    onOpenChange(false)
    onPick(trimmed)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{i18n.t('回应')}</DialogTitle>
          <DialogDescription>{i18n.t('选一个表情回应这条消息。')}</DialogDescription>
        </DialogHeader>
        <div className="im-emoji-grid im-reaction-grid">
          {shown.map((option) => {
            const name = option.label || option.value
            const face = qqFaces && /^\d+$/u.test(option.value)
            return (
              <button key={option.value} type="button" className="im-emoji-item" title={name} aria-label={name} onClick={() => pick(option.value)}>
                {face
                  ? <img src={`https://face.viki.moe/apng/${option.value}.png`} alt={name} className="im-emoji-face-img" referrerPolicy="no-referrer" />
                  : option.value}
              </button>
            )
          })}
        </div>
        {free ? (
          <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); pick(custom) }}>
            <Input value={custom} onChange={(event) => setCustom(event.target.value)} placeholder={i18n.t('其它表情')} aria-label={i18n.t('其它表情')} />
            <Button type="submit" variant="secondary" disabled={!custom.trim()}>{i18n.t('回应')}</Button>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
