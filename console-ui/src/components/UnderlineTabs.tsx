import type { ReactNode, Ref } from 'react'
import { cn } from '@zhin.js/client'

export interface UnderlineTabItem<T extends string = string> {
  readonly id: T
  readonly label: string
  readonly count?: number | null
  readonly icon?: ReactNode
}

export interface UnderlineTabsProps<T extends string = string> {
  items: readonly UnderlineTabItem<T>[]
  value: T
  onChange: (value: T) => void
  ariaLabel?: string
  trailing?: ReactNode
  sticky?: boolean
  rootRef?: Ref<HTMLDivElement>
  className?: string
}

/**
 * Primary-level underline line tabs (no background pill box, 2px cyan active indicator).
 */
export function UnderlineTabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  trailing,
  sticky = true,
  rootRef,
  className,
}: UnderlineTabsProps<T>) {
  return (
    <div
      ref={rootRef}
      className={cn(
        'console-underline-tabs flex items-center justify-between gap-4 border-b border-[#E2EBF0] dark:border-white/[0.08]',
        sticky && 'is-sticky',
        className,
      )}
    >
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="flex min-w-0 items-center gap-5 overflow-x-auto [scrollbar-width:none]"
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
              className={cn(
                'relative inline-flex shrink-0 items-center gap-1.5 pb-2.5 pt-1 text-sm transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-t',
                active
                  ? 'font-semibold text-[#0891B2] dark:text-[#22D3EE]'
                  : 'font-medium text-muted-foreground hover:text-foreground',
              )}
            >
              {item.icon}
              <span>{item.label}</span>
              {typeof item.count === 'number' ? (
                <span
                  className={cn(
                    'inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1.5 text-[11px] font-medium tabular-nums',
                    active
                      ? 'bg-[#ECFEFF] text-[#0891B2] dark:bg-cyan-400/15 dark:text-cyan-300'
                      : 'bg-muted text-muted-foreground',
                  )}
                >
                  {item.count}
                </span>
              ) : null}
              {active ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 -bottom-[1px] h-[2px] rounded-full bg-[#0891B2] dark:bg-[#22D3EE]"
                />
              ) : null}
            </button>
          )
        })}
      </div>
      {trailing ? <div className="shrink-0 pb-2">{trailing}</div> : null}
    </div>
  )
}
