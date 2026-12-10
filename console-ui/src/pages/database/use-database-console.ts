import { useCallback } from 'react'
import { getWebSocketManager, type TableInfo, type DatabaseInfo } from '@zhin.js/client'
import { useConsoleRead } from '../../hooks/use-console-read'

export function useDatabaseConsole() {
  const manager = getWebSocketManager()
  const infoRead = useConsoleRead<DatabaseInfo | null>(() => manager.getDbInfo(), null)
  const tablesRead = useConsoleRead<TableInfo[]>(async () => (await manager.getDbTables()).tables, [])

  const dropTable = useCallback(
    async (table: string) => {
      const result = await manager.dbDropTable(table)
      await tablesRead.refresh()
      return result
    },
    [manager, tablesRead.refresh],
  )
  const select = useCallback(
    (table: string, page = 1, pageSize = 10, where?: unknown) => manager.dbSelect(table, page, pageSize, where),
    [manager],
  )
  const insert = useCallback(
    (table: string, row: unknown) => manager.dbInsert(table, row),
    [manager],
  )
  const update = useCallback(
    (table: string, row: unknown, where: unknown) => manager.dbUpdate(table, row, where),
    [manager],
  )
  const remove = useCallback(
    (table: string, where: unknown) => manager.dbDelete(table, where),
    [manager],
  )
  const kvGet = useCallback(
    (table: string, key: string) => manager.kvGet(table, key),
    [manager],
  )
  const kvSet = useCallback(
    (table: string, key: string, value: unknown, ttl?: number) => manager.kvSet(table, key, value, ttl),
    [manager],
  )
  const kvDelete = useCallback(
    (table: string, key: string) => manager.kvDelete(table, key),
    [manager],
  )
  const kvEntries = useCallback(
    (table: string) => manager.kvGetEntries(table),
    [manager],
  )

  return {
    info: infoRead.data, tables: tablesRead.data, loaded: tablesRead.loaded,
    loading: infoRead.loading || tablesRead.loading, error: tablesRead.error || infoRead.error,
    loadInfo: infoRead.refresh, loadTables: tablesRead.refresh,
    dropTable,
    select,
    insert,
    update,
    remove,
    kvGet,
    kvSet,
    kvDelete,
    kvEntries,
  }
}
