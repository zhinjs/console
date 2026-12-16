import {
  ENDPOINT_RPC,
  INBOX_RPC,
  SIDE_EVENT_PUSH,
  SIDE_EVENT_RPC,
} from '@zhin.js/contract'
import { CONSOLE_MCP_TEST_PATH } from '@zhin.js/console-protocol'

/**
 * Console 只面向当前 Zhin 协议。
 *
 * Endpoint / Inbox 名称来自共享 contract；其余 RPC 与 REST 路径在这里集中声明，
 * 页面不得自行拼写旧别名或尝试新旧接口回退。
 */
export { ENDPOINT_RPC, INBOX_RPC, SIDE_EVENT_PUSH, SIDE_EVENT_RPC }

/** Console pushes this Console reads that the shared contract version does not name yet. */
export const CONSOLE_PUSH = {
  /** A reaction added to or removed from a message (Host `SIDE_EVENT_PUSH.MESSAGE_REACTION`). */
  MESSAGE_REACTION: 'message.reaction',
} as const

export const CONSOLE_RPC = {
  SYSTEM_RESTART: 'system:restart',
  WORKROOMS_GET: 'workrooms:get',
  WORKROOMS_SET: 'workrooms:set',
  SCHEDULE_LIST: 'schedule:list',
  CRON_VALIDATE: 'cron:validate',
  CRON_ADD: 'cron:add',
  CRON_REMOVE: 'cron:remove',
  CRON_PAUSE: 'cron:pause',
  CRON_RESUME: 'cron:resume',
  CRON_SET_AGENT: 'cron:set-agent',
  /**
   * 撤回 / 回应 one chat message (`endpoint.operate`). Declared here until the published contract
   * lists them (`ENDPOINT_RPC.RECALL_MESSAGE` / `REACT_MESSAGE`); older Hosts answer "Unknown RPC type".
   */
  MESSAGE_RECALL: 'endpoint.recall_message',
  MESSAGE_REACT: 'endpoint.react_message',
} as const

/** Layered feature configuration (ADR 0050 §8 / ADR 0055). Older Hosts answer "Unknown RPC type". */
export { FEATURE_RPC } from '@zhin.js/console-protocol'

export const CONSOLE_REST = {
  SYSTEM_STATUS: '/api/system/status',
  STATS: '/api/stats',
  LOGS_STATS: '/api/logs/stats',
  LOGS: '/api/logs',
  LOGS_CLEANUP: '/api/logs/cleanup',
  INTROSPECTION: '/api/introspection',
  COMPONENT_PREVIEW: '/api/introspection/components/render',
  /** `POST`, body `{ name }`：对一个已配置的 MCP 服务做一次性连接测试（`agent.configure`）。 */
  MCP_TEST: `/api${CONSOLE_MCP_TEST_PATH}`,
  MESSAGE_DIAGNOSTICS: '/api/messages/diagnostics',
  COMMAND_PERMISSIONS: '/api/commands/permissions',
  COMMAND_PERMISSION_EXPLAIN: '/api/commands/permissions/explain',
  TASK_PROVIDERS: '/api/tasks/providers',
  TASK_USE_CASES: '/api/tasks/use-cases',
  TASK_CREATE: '/api/tasks/create',
  TASK_CHANGE: '/api/tasks/change',
  AGENT_SESSIONS: '/api/agent/sessions',
} as const

export type SupportedIntrospectionKind =
  | 'commands'
  | 'middlewares'
  | 'components'
  | 'endpoints'
  | 'bindings'
  | 'tools'
  | 'prompt-sections'
  | 'mcp'
