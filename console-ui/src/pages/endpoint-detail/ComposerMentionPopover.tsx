import { useEffect, useRef } from 'react'
import { AtSign, Crown, Shield, Users } from 'lucide-react'
import { cn } from '@zhin.js/console-ui'
import { useI18n } from '../../i18n'
import type { MentionCandidate } from './rich-segments-model.mjs'

function candidateInitials(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return 'U'
  return Array.from(trimmed).slice(0, 2).join('').toUpperCase()
}

export function ComposerMentionPopover({
  candidates,
  activeIndex,
  onHoverIndex,
  onSelect,
}: {
  candidates: readonly MentionCandidate[]
  activeIndex: number
  onHoverIndex: (index: number) => void
  onSelect: (candidate: MentionCandidate) => void
}) {
  const i18n = useI18n()
  const activeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

  if (candidates.length === 0) return null

  return (
    <div
      className="im-mention-popover"
      role="listbox"
      aria-label={i18n.t('选择要提及的成员')}
    >
      <div className="im-mention-popover-head">
        <AtSign className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>{i18n.t('提及成员')}</span>
        <span className="im-mention-popover-hint">{i18n.t('↑↓ 选择 · Enter 确认')}</span>
      </div>
      <div className="im-mention-popover-list">
        {candidates.map((item, idx) => {
          const selected = idx === activeIndex
          const isOwner = item.role === 'owner' || item.role === 'leader'
          const isAdmin = item.role === 'admin' || item.role === 'administrator'
          return (
            <button
              key={item.uid}
              ref={selected ? activeRef : undefined}
              type="button"
              role="option"
              aria-selected={selected}
              className={cn('im-mention-option', selected && 'is-active')}
              onMouseEnter={() => onHoverIndex(idx)}
              onMouseDown={(e) => {
                e.preventDefault()
                onSelect(item)
              }}
            >
              <span className={cn('im-mention-avatar', item.isAll && 'im-mention-avatar--all')}>
                {item.isAll ? <Users className="h-3.5 w-3.5" aria-hidden /> : candidateInitials(item.name)}
              </span>
              <span className="im-mention-info">
                <span className="im-mention-name-row">
                  <span className="im-mention-name">{item.isAll ? i18n.t('全体成员') : item.name}</span>
                  {isOwner ? <Crown className="h-3 w-3 text-amber-500 shrink-0" aria-hidden /> : null}
                  {isAdmin ? <Shield className="h-3 w-3 text-sky-500 shrink-0" aria-hidden /> : null}
                </span>
                {!item.isAll ? <span className="im-mention-uid">{item.uid}</span> : null}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
