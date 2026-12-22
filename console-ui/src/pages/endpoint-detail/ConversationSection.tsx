import { memo } from 'react'
import { useI18n } from '../../i18n'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { ConversationSection as ConversationSectionType } from './types'
import { ConversationRow } from './ConversationRow'
import type { ChatMenuItem } from './ChatContextMenu'
import { sameFields } from './stable-value-model.mjs'

interface ConversationSectionProps {
  section: ConversationSectionType
  collapsed: boolean
  suppressEmpty?: boolean
  onToggle: () => void
  selectionKey: string | null
  onSelectEntry: (entry: ConversationSectionType['entries'][number]) => void
  adapter?: string
  entryMenu?: (entry: ConversationSectionType['entries'][number]) => readonly ChatMenuItem[]
  /** The current day: the rows' times (今天 HH:mm / 昨天) are worded relative to it. */
  today?: string
}

type SectionEntryProps = Pick<ConversationSectionProps, 'onSelectEntry' | 'adapter' | 'entryMenu' | 'today'> & {
  entry: ConversationSectionType['entries'][number]
  active: boolean
}

/** Entries are rebuilt for every arriving message; only the conversations it changed render again. */
const SectionEntry = memo(function SectionEntry({ entry, active, onSelectEntry, adapter, entryMenu }: SectionEntryProps) {
  return <ConversationRow entry={entry} active={active} onSelect={() => onSelectEntry(entry)} adapter={adapter} menu={entryMenu?.(entry)} />
}, ({ entry: previous, ...before }, { entry: next, ...after }) => sameFields(previous, next) && sameFields(before, after))

export function ConversationSection({
  section,
  collapsed,
  suppressEmpty = false,
  onToggle,
  selectionKey,
  onSelectEntry,
  adapter,
  entryMenu,
  today,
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
                <SectionEntry
                  key={key}
                  entry={entry}
                  active={selectionKey === key}
                  onSelectEntry={onSelectEntry}
                  adapter={adapter}
                  entryMenu={entryMenu}
                  today={today}
                />
              )
            })
          )}
        </div>
      )}
    </section>
  )
}
