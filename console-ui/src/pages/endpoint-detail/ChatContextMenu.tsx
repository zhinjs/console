import { useState, type ComponentType, type ReactElement, type ReactNode } from 'react'
import * as Radix from 'radix-ui'
import { Copy, MoreHorizontal } from 'lucide-react'
import { cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@zhin.js/console-ui'
import { useI18n } from '../../i18n'
import { useToast } from '../../components/toast'
import { copyMessageSummary } from './message-reference-model.mjs'

const ContextMenu = Radix.ContextMenu

/** One entry of a chat right-click menu (message, member, avatar). */
export interface ChatMenuItem {
  readonly key: string
  readonly label: string
  /** Longer explanation, shown as the item's tooltip. */
  readonly title?: string
  readonly icon?: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  readonly onSelect?: () => void
  readonly danger?: boolean
  readonly disabled?: boolean
  /** Starts a new group (a separator is drawn above it). */
  readonly separated?: boolean
  /** Opens a dialog instead of acting at once; rendered only while open. */
  readonly dialog?: (props: { open: boolean; onOpenChange: (open: boolean) => void }) => ReactNode
}

type ItemPrimitive = ComponentType<{ className?: string; disabled?: boolean; title?: string; onSelect?: () => void; 'data-variant'?: string; children?: ReactNode }>

function renderItems(items: readonly ChatMenuItem[], Item: ItemPrimitive, Separator: ComponentType<{ className?: string }>, openDialog: (key: string) => void) {
  const out: ReactNode[] = []
  items.forEach((item, index) => {
    if (item.separated && index > 0) out.push(<Separator key={`${item.key}-sep`} className="-mx-1 my-1 h-px bg-line" />)
    const Icon = item.icon
    out.push(
      <Item
        key={item.key}
        className="console-menu-item im-menu-item relative flex cursor-default select-none items-center gap-3 px-3 py-1 outline-none transition-colors data-[disabled]:pointer-events-none data-[disabled]:opacity-40"
        data-variant={item.danger ? 'danger' : undefined}
        disabled={item.disabled}
        title={item.title}
        onSelect={() => { if (item.dialog) openDialog(item.key); else item.onSelect?.() }}
      >
        {Icon ? <Icon className="size-4 shrink-0" aria-hidden /> : null}
        <span>{item.label}</span>
      </Item>,
    )
  })
  return out
}

/**
 * QQ-style actions: nothing is drawn on the target; a right click (a long press on touch screens)
 * opens the menu. Keyboard users reach the same menu through the 「更多」 button handed to
 * `children`, which stays visually hidden until it is focused.
 */
export function ChatContextMenu({ items, label, children }: {
  items: readonly ChatMenuItem[]
  /** Accessible name of the menu and of its keyboard button. */
  label: string
  children: (menuButton: ReactNode) => ReactElement
}) {
  const i18n = useI18n()
  const toast = useToast()
  const [dialog, setDialog] = useState<string | null>(null)
  const [selection, setSelection] = useState('')
  const active = dialog ? items.find(item => item.key === dialog) : undefined
  const copySelection = async () => {
    const result = await copyMessageSummary(selection, typeof navigator === 'undefined' ? undefined : navigator.clipboard, typeof document === 'undefined' ? undefined : document)
    if (result === 'copied') toast.success(i18n.t('已复制'))
    else toast.error(i18n.t('复制失败，请选中消息文本手动复制。'))
  }
  // Text selected inside the row is offered first, like QQ's 「复制」 on a selection.
  const all: readonly ChatMenuItem[] = selection
    ? [{ key: '__selection', label: i18n.t('复制选中内容'), icon: Copy, onSelect: () => { void copySelection() } }, ...items.map((item, index) => index === 0 ? { ...item, separated: true } : item)]
    : items
  const menuButton = items.length ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="im-menu-kbd-trigger" aria-label={label} title={label}>
          <MoreHorizontal className="size-4" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label={label} className="im-context-menu min-w-44">
        {renderItems(items, DropdownMenuItem as unknown as ItemPrimitive, DropdownMenuSeparator, setDialog)}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null
  if (!items.length) return <>{children(null)}</>
  return (
    <>
      <ContextMenu.Root
        modal={false}
        onOpenChange={(open) => {
          if (!open) return
          const text = typeof window !== 'undefined' ? window.getSelection?.()?.toString().trim() ?? '' : ''
          setSelection(text)
        }}
      >
        <ContextMenu.Trigger asChild>{children(menuButton)}</ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content data-slot="popover" aria-label={label} className={cn('console-popover im-context-menu min-w-44')}>
            {renderItems(all, ContextMenu.Item as unknown as ItemPrimitive, ContextMenu.Separator, setDialog)}
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
      {active?.dialog ? active.dialog({ open: true, onOpenChange: (open) => { if (!open) setDialog(null) } }) : null}
    </>
  )
}
