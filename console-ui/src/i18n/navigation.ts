import { translate, type Locale } from './locale.mjs'
import type { ConsoleRouteRecord } from '@zhin.js/client'

// Plugin titles use only explicit provider metadata; shell-owned path/name pairs use our catalog.
const builtinNames: Readonly<Record<string, string>> = {
  "/dashboard": "总览",
  "/ai": "AI 中心",
  "/logs": "运行记录",
  "/tasks": "场景向导",
  "/use-cases/group-welcome": "群欢迎配置流程",
  "/schedules": "定时任务",
  "/endpoints": "聊天账号",
  "/agent/workbench": "机器人状态",
  "/agent/replay": "决策回放",
  "/agent/skills": "技能助手",
  "/agent/ambient": "群聊插话",
  "/agent/usage": "Token 用量",
  "/agent/workrooms": "Workroom",
  "/agent/workrooms/catalog": "Workroom 配置",
  "/scenario-lab": "消息试验台",
  "/introspection": "运行时能力",
  "/permissions": "命令权限说明",
  "/agent/sessions": "聊天记录",
  "/agent/models": "个人模型",
  "/plugins": "插件中心",
  "/plugins/:name": "插件详情",
  "/marketplace": "功能商店",
  "/config": "系统设置",
  "/env": "环境变量",
  "/files": "项目文件",
  "/database": "数据库",
  "/endpoints/:adapter/:endpointId": "账号会话",
  "/:adapter/:endpointId": "账号会话"
}

export function routeLabel(route: ConsoleRouteRecord, locale: Locale): string {
  // Keep compatibility with older published client types while the optional metadata rolls out.
  const titles = (route.meta as { readonly titleI18n?: Readonly<Partial<Record<Locale, string>>> } | undefined)?.titleI18n
  const provided = titles && Object.hasOwn(titles, locale) ? titles[locale] : undefined
  if (typeof provided === 'string' && provided.trim()) return provided
  return builtinNames[route.path] === route.name ? translate(locale, route.name) : route.name
}
