import { useI18n } from '../../i18n'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { ConversationSection as ConversationSectionType } from './types'
import { ConversationRow } from './ConversationRow'
import type { ChatMenuItem } from './ChatContextMenu'

interface ConversationSectionProps {
  section: ConversationSectionType
  collapsed: boolean
  suppressEmpty?: boolean
  onToggle: () => void
  selectionKey: string | null
  onSelectEntry: (entry: ConversationSectionType['entries'][number]) => void
  adapter?: string
  entryMenu?: (entry: ConversationSectionType['entries'][number]) => readonly ChatMenuItem[]
}

export function ConversationSection({
  section,
  collapsed,
  suppressEmpty = false,
  onToggle,
  selectionKey,
  onSelectEntry,
  adapter,
  entryMenu,
}: ConversationSectionProps) {
  const i18n = useI18n()
  const count = section.entries.length

  return (
    <section className="im-conversation-section" aria-label={i18n.t(section.title)}>
      <button
        type="button"
        className="im-section-header"
        onClick={onToggle}
        aria-expanded={!collapsed}
      >
        <span className="im-section-chevron" aria-hidden>
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
        <span className="im-section-title">{i18n.t(section.title)}</span>
        <span className="im-section-count-badge">{count}</span>
      </button>
      {!collapsed && (
        <div className="im-section-panel">
          {count === 0 ? (
            suppressEmpty ? null : <p className="im-section-empty">{section.emptyHint ?? i18n.t("暂无会话")}</p>
          ) : (
            section.entries.map((entry) => {
              const key = `${entry.channelType}-${entry.id}`
              return (
                <ConversationRow
                  key={key}
                  entry={entry}
                  active={selectionKey === key}
                  onSelect={() => onSelectEntry(entry)}
                  adapter={adapter}
                  menu={entryMenu?.(entry)}
                />
              )
            })
          )}
        </div>
      )}
    </section>
  )
}
