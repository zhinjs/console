import type { ReactNode, Ref } from 'react'
import { cn } from '@zhin.js/client'

export interface PageTabItem<T extends string = string> {
  readonly id: T
  readonly label: string
  readonly count?: number | null
  readonly icon?: ReactNode
}

export interface PageTabsProps<T extends string = string> {
  items: readonly PageTabItem<T>[]
  value: T
  onChange: (value: T) => void
  ariaLabel?: string
  trailing?: ReactNode
  sticky?: boolean
  rootRef?: Ref<HTMLDivElement>
  className?: string
}

/**
 * Page-level tabs: the library's segmented control with item counts, icons and a trailing slot,
 * so a page's own tabs read as selected the same way as the sidebar.
 */
export function PageTabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  trailing,
  sticky = true,
  rootRef,
  className,
}: PageTabsProps<T>) {
  return (
    <div
      ref={rootRef}
      className={cn(
        'console-page-tabs flex items-center justify-between gap-4',
        sticky && 'is-sticky',
        className,
      )}
    >
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="console-segmented inline-flex min-w-0 max-w-full items-center gap-1 overflow-x-auto p-1 [scrollbar-width:none]"
      >
        {items.map((item) => {
          const active = item.id === value
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(item.id)}
              className="console-segment console-touch inline-flex shrink-0 items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {item.icon}
              <span>{item.label}</span>
              {typeof item.count === 'number' ? (
                <span
                  className={cn(
                    'inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1.5 text-[11px] font-medium tabular-nums',
                    active ? 'bg-surface text-brand-text' : 'bg-sunken text-muted-foreground',
                  )}
                >
                  {item.count}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
      {trailing ? <div className="shrink-0">{trailing}</div> : null}
    </div>
  )
}
