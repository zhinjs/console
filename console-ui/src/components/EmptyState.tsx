import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@zhin.js/client'

export interface EmptyStateProps {
  icon: LucideIcon
  title: string
  description?: string
  action?: ReactNode
  secondaryAction?: ReactNode
  footer?: ReactNode
  compact?: boolean
  className?: string
}

/**
 * Unified compact empty state primitive (<= 260px height, no nested double-card boxes).
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  secondaryAction,
  footer,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      role="status"
      className={cn(
        'flex flex-col items-center justify-center rounded-[var(--console-card-radius)] border border-[color:var(--console-border-subtle)] bg-[hsl(var(--console-surface))] text-center',
        compact ? 'min-h-[180px] gap-2.5 px-6 py-7' : 'min-h-[240px] gap-3 px-6 py-10',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="inline-flex h-10 w-10 items-center justify-center rounded-sm border border-[color:var(--console-border-subtle)] bg-[hsl(var(--console-sunken))] text-[hsl(var(--console-primary))]"
      >
        <Icon className="h-5 w-5" />
      </span>
      <div className="max-w-md space-y-1">
        <h3 className="text-[15px] font-semibold tracking-tight text-foreground">{title}</h3>
        {description ? (
          <p className="text-[13px] leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {(action || secondaryAction) ? (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {action}
          {secondaryAction}
        </div>
      ) : null}
      {footer ? (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2 border-t border-border/60 pt-3">
          {footer}
        </div>
      ) : null}
    </div>
  )
}
