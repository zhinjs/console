import type * as React from "react"
import { useRef } from "react"
import * as Radix from "radix-ui"
import { cn } from "@zhin.js/ui"
import { X } from "lucide-react"
import { useI18n } from "../i18n"

const DialogPrimitive = Radix.Dialog

export interface SlideOverDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  footer?: React.ReactNode
  children: React.ReactNode
  widthClassName?: string
}

export function SlideOverDrawer({
  open,
  onOpenChange,
  title,
  description,
  footer,
  children,
  widthClassName,
}: SlideOverDrawerProps): React.ReactElement | null {
  const i18n = useI18n()
  const openerRef = useRef<Element | null>(null)

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="console-drawer-overlay" />
        <DialogPrimitive.Content
          onOpenAutoFocus={() => { openerRef.current = document.activeElement }}
          onCloseAutoFocus={(event) => {
            // Radix only returns the focus to a Dialog.Trigger; opened by state, it would end on <body>.
            const opener = openerRef.current
            if (!(opener instanceof HTMLElement) || !opener.isConnected || document.activeElement !== document.body) return
            event.preventDefault()
            opener.focus()
          }}
          className={cn(
            "console-drawer-panel fixed inset-x-0 bottom-0 top-auto z-50 flex h-auto max-h-[90dvh] w-full max-w-[100vw] flex-col overflow-hidden rounded-t-[var(--console-radius-7,28px)] border-0 bg-card shadow-[var(--console-dialog-elevation)] sm:inset-y-3 sm:right-3 sm:left-auto sm:h-[calc(100dvh-1.5rem)] sm:max-h-none sm:max-w-lg sm:rounded-[var(--console-radius-7,28px)] sm:border-0",
            widthClassName,
          )}
        >
          <div
            className="mx-auto mt-2.5 mb-0.5 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
            aria-hidden="true"
          />
          <div className="sticky top-0 z-10 flex shrink-0 items-start justify-between gap-4 bg-card px-6 pt-5 pb-3">
            <div className="min-w-0 space-y-1">
              <DialogPrimitive.Title className="text-[0.9375rem] font-semibold leading-snug tracking-[-0.01em] text-foreground">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="text-[length:var(--console-text-label)] leading-relaxed text-muted-foreground">
                  {description}
                </DialogPrimitive.Description>
              ) : (
                <DialogPrimitive.Description className="sr-only">
                  {title}
                </DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close
              aria-label={i18n.t("关闭")}
              className="console-icon-button -mr-1.5 -mt-1 shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only">{i18n.t("关闭")}</span>
            </DialogPrimitive.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5">
            {children}
          </div>

          {footer ? (
            <div className="sticky bottom-0 z-10 flex shrink-0 items-center justify-end gap-2 bg-card px-6 py-4">
              {footer}
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
