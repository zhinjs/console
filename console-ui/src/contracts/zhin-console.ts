import {
  ENDPOINT_RPC,
  INBOX_RPC,
  SIDE_EVENT_PUSH,
  SIDE_EVENT_RPC,
} from '@zhin.js/contract'

/**
 * Console 只面向当前 Zhin 协议。
 *
 * Endpoint / Inbox 名称来自共享 contract；其余 RPC 与 REST 路径在这里集中声明，
 * 页面不得自行拼写旧别名或尝试新旧接口回退。
 */
export { ENDPOINT_RPC, INBOX_RPC, SIDE_EVENT_PUSH, SIDE_EVENT_RPC }

export const CONSOLE_RPC = {
  CONFIG_EXPLAIN: 'config:explain',
  SYSTEM_RESTART: 'system:restart',
  WORKROOMS_GET: 'workrooms:get',
  WORKROOMS_SET: 'workrooms:set',
  WORKROOM_PROFILE_STATUS: 'workroom.profile.status',
  WORKROOM_PROFILE_BOOTSTRAP: 'workroom.profile.bootstrap',
  SCHEDULE_LIST: 'schedule:list',
  SCHEDULE_VALIDATE: 'schedule:validate',
  SCHEDULE_ADD: 'schedule:add',
  SCHEDULE_UPDATE: 'schedule:update',
  SCHEDULE_SET_AGENT: 'schedule:set-agent',
  SCHEDULE_PAUSE: 'schedule:pause',
  SCHEDULE_RESUME: 'schedule:resume',
  SCHEDULE_REMOVE: 'schedule:remove',
  SCHEDULE_RUN: 'schedule:run',
} as const

export const CONSOLE_REST = {
  SYSTEM_STATUS: '/api/system/status',
  STATS: '/api/stats',
  LOGS_STATS: '/api/logs/stats',
  LOGS: '/api/logs',
  LOGS_CLEANUP: '/api/logs/cleanup',
  INTROSPECTION: '/api/introspection',
  COMPONENT_PREVIEW: '/api/introspection/components/render',
  MESSAGE_DIAGNOSTICS: '/api/messages/diagnostics',
  COMMAND_PERMISSIONS: '/api/commands/permissions',
  COMMAND_PERMISSION_EXPLAIN: '/api/commands/permissions/explain',
  TASK_PROVIDERS: '/api/tasks/providers',
  TASK_USE_CASES: '/api/tasks/use-cases',
  TASK_CREATE: '/api/tasks/create',
  TASK_CHANGE: '/api/tasks/change',
  AGENT_SESSIONS: '/api/agent/sessions',
  WORKROOM_RUNS: '/api/agent/workroom/runs',
  SCHEDULES: '/api/schedules',
  SCHEDULE_EXECUTIONS: '/api/schedules/executions',
  SCHEDULE_EXECUTION: '/api/schedules/execution',
  SCHEDULE_EXECUTIONS_CLEANUP: '/api/schedules/executions/cleanup',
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
