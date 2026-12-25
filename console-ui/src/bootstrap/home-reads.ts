import { LOGIN_RPC } from '@zhin.js/console'
import { CONSOLE_REST, ENDPOINT_RPC } from '../contracts/zhin-console'
import type { ConsoleAccess } from '../utils/console-access.mjs'
import { hasConsolePermission } from '../utils/console-access.mjs'

export const RECENT_LOGS_LIMIT = 5

/** What 首页 reads over REST; `client/early.ts` asks for all of it before the page's code is here. */
export const HOME_READS = {
  stats: CONSOLE_REST.STATS,
  status: CONSOLE_REST.SYSTEM_STATUS,
  logStats: CONSOLE_REST.LOGS_STATS,
  recentLogs: `${CONSOLE_REST.LOGS}?page=1&pageSize=${RECENT_LOGS_LIMIT}`,
  tools: `${CONSOLE_REST.INTROSPECTION}/tools?page=1&pageSize=1`,
  bindings: `${CONSOLE_REST.INTROSPECTION}/bindings?page=1&pageSize=1`,
  mcp: `${CONSOLE_REST.INTROSPECTION}/mcp?page=1&pageSize=100`,
} as const

export const CONTROL_RPC = 'plugin.root.control'

/** The RPCs 首页 adds to them, for what `access` allows. */
export function homeRpcs(access: ConsoleAccess): string[] {
  return [
    ...(hasConsolePermission('agent.configure', access) ? [CONTROL_RPC] : []),
    ...(hasConsolePermission('endpoint.view', access) ? [ENDPOINT_RPC.LIST] : []),
    ...(hasConsolePermission('endpoint.view', access) && hasConsolePermission('endpoint.operate', access) ? [LOGIN_RPC.LIST] : []),
  ]
}
