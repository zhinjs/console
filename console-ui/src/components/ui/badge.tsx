import type * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@zhin.js/client"

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-4 tracking-[0.01em] transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-primary/20 bg-primary/12 text-primary dark:border-primary/30 dark:bg-primary/20 dark:text-primary",
        secondary:
          "border-white/75 bg-white/65 text-slate-700 backdrop-blur-sm dark:border-white/10 dark:bg-white/[0.08] dark:text-slate-200",
        destructive:
          "border-rose-500/20 bg-rose-500/12 text-rose-700 dark:border-rose-400/25 dark:bg-rose-500/15 dark:text-rose-300",
        outline:
          "border-slate-300/80 bg-white/45 text-foreground backdrop-blur-sm dark:border-white/15 dark:bg-white/[0.04] dark:text-slate-200",
        success:
          "border-emerald-500/20 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-500/15 dark:text-emerald-300",
        warning:
          "border-amber-500/25 bg-amber-500/14 text-amber-800 dark:border-amber-400/25 dark:bg-amber-500/15 dark:text-amber-300",
        info:
          "border-teal-500/20 bg-teal-500/12 text-teal-700 dark:border-teal-400/25 dark:bg-teal-500/15 dark:text-teal-300",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

export type BadgeProps = React.ComponentPropsWithoutRef<"span"> &
  VariantProps<typeof badgeVariants>

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { Badge, badgeVariants }
