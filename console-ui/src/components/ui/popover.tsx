import type * as React from 'react'
import { forwardRef } from 'react'
import { Popover as Primitive } from 'radix-ui'
import { cn } from '@zhin.js/client'

export const Popover = Primitive.Root
export const PopoverTrigger = Primitive.Trigger
export const PopoverContent = forwardRef<React.ComponentRef<typeof Primitive.Content>, React.ComponentPropsWithoutRef<typeof Primitive.Content>>(
  ({ className, align = 'start', sideOffset = 8, ...props }, ref) => <Primitive.Portal>
    <Primitive.Content ref={ref} align={align} sideOffset={sideOffset} collisionPadding={12}
      className={cn('z-50 rounded-2xl border border-white/90 bg-white/88 p-4 text-popover-foreground backdrop-blur-2xl shadow-[0_18px_44px_-8px_rgba(15,23,42,0.14)] outline-none dark:border-white/12 dark:bg-slate-900/88 dark:shadow-[0_22px_52px_-10px_rgba(0,0,0,0.55)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2', className)} {...props} />
  </Primitive.Portal>,
)
PopoverContent.displayName = 'PopoverContent'
