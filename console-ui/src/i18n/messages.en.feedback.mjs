/** English copy for the deployment feedback round (zhinjs/zhin#1250): navigation, logs, models, tasks, usage. */
export const feedbackMessages = Object.freeze({
  // Navigation
  "核心": "Core",
  "插件页面": "Plugin pages",
  "Console 角色": "Console roles",
  "管理 Console 权限角色，内置角色只读；聊天权限请在「账号与会话」设置。": "Manage Console permission roles (built-ins are read-only). Set chat roles under Accounts & conversations.",
  // Instance logs
  "采集于 {0}": "Collected at {0}",
  // Searchable select
  "搜索…": "Search…",
  "没有匹配的选项": "No matching options",
  // AI & models
  "当前聊天模型": "Current chat model",
  "默认聊天模型 · {0} 处改用其他模型": "Default chat model · {0} elsewhere use another",
  "这些地方的聊天改用了其他模型：{0}": "These chat through another model: {0}",
  "会话 {0}": "Conversation {0}",
  "在用": "In use",
  "未引用": "Unused",
  "生图": "Image gen",
  "其他服务": "Other services",
  "{0} 在用 · 共 {1} 个模型": "{0} in use · {1} total",
  "共 {0} 个模型": { one: "{0} model", other: "{0} models" },
  // Scheduled tasks
  "插件内部任务": "Plugin internal tasks",
  "插件后台轮询与清理，出错时会上报。": "Background plugin polling and cleanup; errors surface above.",
  "插件自己的轮询、清理与刷盘，不需要配置。": "A plugin's own polling, cleanup and flushing; nothing to configure.",
  "最近一次：": "Last run: ",
  "{0} 个已暂停 · 另有 {1} 个插件内部任务": "{0} paused · plus {1} plugin internal tasks",
  // Token usage
  "按本机时区 {0} 显示（实例时区 {1}）": "Shown in this device's time zone {0} (instance: {1})",
  "按本机时区 {0} 显示": "Shown in this device's time zone {0}",
  // Agent workbench
  "按「AI 与模型 → 用途」实际生效的绑定": "The binding in force under AI & models → Purposes",
  "（跟随「AI 与模型 → 用途」）": "(follows AI & models → Purposes)",
  "最近 7 天还没有 Agent 对话": "No Agent conversations in the last 7 days",
})
