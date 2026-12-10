import { useI18n } from '../../i18n'
import type { TableInfo } from '@zhin.js/client'
import { Key } from 'lucide-react'
import { EmptyState } from '../../components/empty-state'

interface ColumnMeta {
  type: string
  primary?: boolean
  nullable?: boolean
  default?: unknown
}

function formatDefaultValue(value: unknown): string {
  if (value === null) return 'null'
  if (typeof value === 'string') return value
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

export function SchemaTableView({ tableInfo }: { tableInfo?: TableInfo }) {
  const i18n = useI18n()
  const entries = tableInfo?.columns
    ? (Object.entries(tableInfo.columns) as [string, ColumnMeta][])
    : []

  if (!entries.length) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <EmptyState compact title={i18n.t("暂无表结构信息")} />
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      <div
        className="flex-1 min-h-0 min-w-0 overflow-auto overscroll-contain scroll-smooth touch-pan-x touch-pan-y"
        role="region"
        aria-label={i18n.t("表结构")}
      >
        <table className="w-full min-w-[34rem] border-collapse text-sm">
          <thead className="sticky top-0 z-10 backdrop-blur-md bg-white/85 dark:bg-slate-900/85">
            <tr className="border-b border-border/60">
              <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground whitespace-nowrap">
                {i18n.t("列名")}
              </th>
              <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground whitespace-nowrap">
                {i18n.t("类型")}
              </th>
              <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground whitespace-nowrap">
                {i18n.t("主键")}
              </th>
              <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground whitespace-nowrap">
                {i18n.t("可空")}
              </th>
              <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground whitespace-nowrap">
                {i18n.t("默认值")}
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map(([col, def]) => (
              <tr
                key={col}
                className="border-b border-border/45 hover:bg-primary/[0.04] dark:hover:bg-primary/[0.08] transition-colors"
              >
                <td className="px-4 py-2.5 font-mono text-xs font-medium text-foreground whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5">
                    {def.primary ? (
                      <Key className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                    ) : null}
                    <span>{col}</span>
                  </span>
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap">
                  <span className="inline-flex items-center rounded-md border border-border/60 bg-muted/50 px-2 py-0.5 font-mono text-[11px] text-foreground/90">
                    {def.type}
                  </span>
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap">
                  {def.primary ? (
                    <span className="inline-flex items-center rounded-full bg-primary/12 px-2 py-0.5 font-mono text-[11px] font-medium text-primary ring-1 ring-inset ring-primary/20">
                      (PK)
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground/50">—</span>
                  )}
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap">
                  {def.nullable === false ? (
                    <span className="inline-flex items-center rounded-md border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-700 dark:text-amber-300">
                      NOT NULL
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-md border border-border/50 bg-muted/35 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      NULL
                    </span>
                  )}
                </td>
                <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground whitespace-nowrap">
                  {def.default !== undefined ? (
                    <span className="inline-block max-w-[240px] truncate align-bottom text-foreground/85" title={formatDefaultValue(def.default)}>
                      {formatDefaultValue(def.default)}
                    </span>
                  ) : (
                    <span className="text-muted-foreground/50">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="shrink-0 border-t border-border/50 bg-white/55 dark:bg-slate-900/55 backdrop-blur-md px-4 py-2 flex items-center justify-between text-xs text-muted-foreground">
        <span className="tabular-nums">{i18n.t("{0} 列", [entries.length])}</span>
      </div>
    </div>
  )
}
