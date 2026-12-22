import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode } from 'react'
import * as Radix from 'radix-ui'
import { Copy, MoreHorizontal } from 'lucide-react'
import { cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@zhin.js/console-ui'
import { useI18n } from '../../i18n'
import { useToast } from '../../components/toast'
import { copyMessageSummary } from './message-reference-model.mjs'

const ContextMenu = Radix.ContextMenu
const Slot = Radix.Slot.Root

/** How long a touch is held to open the menu (Radix ContextMenu's own delay). */
const LONG_PRESS_MS = 700

// The element a menu was last opened from: 「复制选中内容」 only offers text selected inside that region.
let lastMenuTarget: EventTarget | null = null
// Whether the last input was a key: Shift+F10 and the menu key open a menu without a pointer press.
let lastInputWasKey = false
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  const remember = (event: Event) => { lastMenuTarget = event.target }
  document.addEventListener('pointerdown', (event) => { remember(event); lastInputWasKey = false }, true)
  document.addEventListener('keydown', () => { lastInputWasKey = true }, true)
  document.addEventListener('contextmenu', remember, true)
}

function selectionInsideMenuRegion(): string {
  if (typeof window === 'undefined') return ''
  const selection = window.getSelection?.()
  const text = selection?.toString().trim() ?? ''
  if (!text || !selection?.rangeCount) return ''
  const region = lastMenuTarget instanceof Element ? lastMenuTarget.closest('[data-chat-menu-region]') : null
  return region?.contains(selection.getRangeAt(0).commonAncestorContainer) ? text : ''
}

interface MenuRegion { open: boolean; openAt: (x: number, y: number) => void }
const MenuRegionContext = createContext<MenuRegion | null>(null)

/**
 * The right-clickable region of a {@link ChatContextMenu}: its one child element. Regions never nest:
 * a long press would open the menu of every region the touch passes through.
 *
 * It only listens; the Radix menu is mounted when the region is first opened. Every mounted Radix menu
 * keeps document-level key and pointer listeners, so one per row (hundreds of messages, members and
 * conversations) made each key press in the composer slow.
 */
export function ChatMenuTrigger({ children }: { children: ReactElement; asChild?: boolean }) {
  const region = useContext(MenuRegionContext)
  const longPress = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const cancelLongPress = () => clearTimeout(longPress.current)
  useEffect(() => cancelLongPress, [])
  const cancelTouch = (event: ReactPointerEvent) => { if (event.pointerType !== 'mouse') cancelLongPress() }
  return (
    <Slot
      data-chat-menu-region=""
      data-state={region?.open ? 'open' : 'closed'}
      style={{ WebkitTouchCallout: 'none' }}
      onContextMenu={(event: ReactMouseEvent) => {
        if (event.defaultPrevented) return
        cancelLongPress()
        event.preventDefault()
        region?.openAt(event.clientX, event.clientY)
      }}
      onPointerDown={(event: ReactPointerEvent) => {
        if (event.defaultPrevented || event.pointerType === 'mouse') return
        cancelLongPress()
        const { clientX, clientY } = event
        longPress.current = setTimeout(() => region?.openAt(clientX, clientY), LONG_PRESS_MS)
      }}
      onPointerMove={cancelTouch}
      onPointerCancel={cancelTouch}
      onPointerUp={cancelTouch}
    >
      {children}
    </Slot>
  )
}

export interface ChatContextMenuParts {
  /** Keyboard entry to the same menu; place it outside the trigger region. */
  menuButton: ReactNode
  /** Wrap the right-clickable region in it (`asChild`). */
  Trigger: typeof ChatMenuTrigger
}

/** No menu: the region renders as it is. */
function PassThroughTrigger({ children }: { children?: ReactNode; asChild?: boolean }) {
  return <>{children}</>
}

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
 * Focuses the first entry of a menu that was opened by keyboard and mounted for it: Radix does so only
 * for a key press it has seen, and this one came before it was mounted.
 */
function useFocusFirstEntry(byKeyboard: boolean) {
  const content = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!byKeyboard) return
    const frame = requestAnimationFrame(() => content.current?.querySelector<HTMLElement>('[role="menuitem"]:not([data-disabled])')?.focus())
    return () => cancelAnimationFrame(frame)
  }, [byKeyboard])
  return content
}

/** The Radix menu of a region, mounted on first use and opened where each request points. */
function RegionMenu({ request, label, onOpenChange, children }: {
  request: { x: number; y: number }
  label: string
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [byKeyboard] = useState(() => lastInputWasKey) // later openings are seen by Radix itself
  const content = useFocusFirstEntry(byKeyboard)
  // Radix opens a context menu from its trigger's `contextmenu` event only, at the event's position.
  useLayoutEffect(() => {
    anchor.current?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: request.x, clientY: request.y }))
  }, [request])
  return (
    <ContextMenu.Root modal={false} onOpenChange={onOpenChange}>
      <ContextMenu.Trigger ref={anchor} hidden />
      <ContextMenu.Portal>
        <ContextMenu.Content ref={content} data-slot="popover" aria-label={label} className={cn('console-popover im-context-menu min-w-44')}>
          {children}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}

/** Keyboard entry to the menu: a plain button until it is first used, then the Radix menu's trigger. */
function KeyboardMenu({ label, children }: { label: string; children: () => ReactNode }) {
  const [used, setUsed] = useState<{ byKeyboard: boolean } | null>(null)
  const content = useFocusFirstEntry(used?.byKeyboard ?? false)
  const icon = <MoreHorizontal className="size-4" aria-hidden />
  if (!used) {
    return (
      <button
        type="button"
        className="im-menu-kbd-trigger"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={false}
        data-state="closed"
        onClick={(event) => setUsed({ byKeyboard: event.detail === 0 })}
        onKeyDown={(event: KeyboardEvent) => { if (event.key === 'ArrowDown') { event.preventDefault(); setUsed({ byKeyboard: true }) } }}
      >
        {icon}
      </button>
    )
  }
  return (
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger asChild>
        <button type="button" className="im-menu-kbd-trigger" aria-label={label} title={label}>{icon}</button>
      </DropdownMenuTrigger>
      <DropdownMenuContent ref={content} align="end" aria-label={label} className="im-context-menu min-w-44">
        {children()}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * QQ-style actions: nothing is drawn on the target; a right click (a long press on touch screens)
 * on the region wrapped in `Trigger` opens the menu. Keyboard users reach the same menu through
 * `menuButton`, which stays visually hidden until it is focused.
 */
export function ChatContextMenu({ items, label, children }: {
  items: readonly ChatMenuItem[]
  /** Accessible name of the menu and of its keyboard button. */
  label: string
  children: (parts: ChatContextMenuParts) => ReactElement
}) {
  const i18n = useI18n()
  const toast = useToast()
  const [dialog, setDialog] = useState<string | null>(null)
  const [selection, setSelection] = useState('')
  // Where the menu was last asked for; null until then, and no Radix menu is mounted before.
  const [request, setRequest] = useState<{ x: number; y: number } | null>(null)
  const [open, setOpen] = useState(false)
  const region = useMemo<MenuRegion>(() => ({
    open,
    openAt: (x, y) => { setSelection(selectionInsideMenuRegion()); setRequest({ x, y }) },
  }), [open])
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
  if (!items.length) return <>{children({ menuButton: null, Trigger: PassThroughTrigger as unknown as typeof ChatMenuTrigger })}</>
  return (
    <>
      <MenuRegionContext.Provider value={region}>
        {children({
          menuButton: <KeyboardMenu label={label}>{() => renderItems(items, DropdownMenuItem as unknown as ItemPrimitive, DropdownMenuSeparator, setDialog)}</KeyboardMenu>,
          Trigger: ChatMenuTrigger,
        })}
      </MenuRegionContext.Provider>
      {request ? (
        <RegionMenu request={request} label={label} onOpenChange={setOpen}>
          {renderItems(all, ContextMenu.Item as unknown as ItemPrimitive, ContextMenu.Separator, setDialog)}
        </RegionMenu>
      ) : null}
      {active?.dialog ? active.dialog({ open: true, onOpenChange: (open) => { if (!open) setDialog(null) } }) : null}
    </>
  )
}
