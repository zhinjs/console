import type * as React from "react"
import { forwardRef } from "react"
import * as Radix from "radix-ui"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@zhin.js/client"

const buttonVariants = cva(
  "console-control inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-[length:var(--console-text-body)] font-medium transition-all duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-slate-900 text-white shadow-[0_6px_16px_-6px_rgba(15,23,42,0.35)] hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:shadow-[0_6px_16px_-6px_rgba(0,0,0,0.45)] dark:hover:bg-white",
        destructive:
          "bg-rose-600 text-white shadow-[0_6px_16px_-6px_rgba(225,29,72,0.35)] hover:bg-rose-700 dark:bg-rose-500 dark:text-white dark:hover:bg-rose-400",
        outline:
          "border border-white/80 bg-white/65 text-foreground backdrop-blur-md shadow-[0_2px_8px_-2px_rgba(15,23,42,0.06)] hover:bg-white/90 hover:border-white dark:border-white/10 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] dark:hover:border-white/15",
        secondary:
          "border border-white/60 bg-slate-900/[0.05] text-foreground backdrop-blur-sm hover:bg-slate-900/[0.09] dark:border-white/10 dark:bg-white/[0.08] dark:hover:bg-white/[0.14]",
        ghost:
          "text-foreground hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.08]",
        link: "text-primary underline-offset-4 hover:underline active:scale-100",
      },
      size: {
        default: "h-[var(--console-control-height)] px-4 py-2",
        sm: "h-[var(--console-control-height-sm)] rounded-xl px-3 text-[length:var(--console-text-caption)]",
        lg: "h-[var(--console-control-height)] rounded-xl px-8",
        icon: "h-[var(--console-control-height)] w-[var(--console-control-height)] rounded-xl",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Slot = Radix.Slot.Root

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
