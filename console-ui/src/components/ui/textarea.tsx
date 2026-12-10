import type * as React from "react"
import { forwardRef } from "react"
import { cn } from "@zhin.js/client"

const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        className={cn(
          "console-control flex min-h-[88px] w-full rounded-xl border border-slate-200/90 bg-white/75 px-3.5 py-2.5 leading-relaxed text-[length:var(--console-text-body)] text-foreground backdrop-blur-md transition-all duration-150 placeholder:text-muted-foreground/80 hover:border-slate-300/90 focus-visible:outline-none focus-visible:border-primary/60 focus-visible:bg-white/95 focus-visible:ring-2 focus-visible:ring-primary/35 aria-[invalid=true]:border-destructive/70 aria-[invalid=true]:focus-visible:ring-destructive/25 disabled:cursor-not-allowed disabled:bg-muted/60 disabled:opacity-60 dark:border-white/12 dark:bg-white/[0.05] dark:hover:border-white/20 dark:focus-visible:bg-white/[0.08] dark:focus-visible:border-primary/65",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Textarea.displayName = "Textarea"

export { Textarea }
