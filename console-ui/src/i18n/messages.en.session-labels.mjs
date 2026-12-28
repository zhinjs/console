/** Session names on 聊天记录 / 机器人状态 / 工具审批 (hashed session keys, zhin 1.9). */
export const sessionLabelMessages = Object.freeze({
  "没找到这个会话对应的聊天": "Couldn't find the chat behind this session",
  "读到的记录里没有写明它来自哪段聊天（较早的记录、较旧的 Host，或当前身份不能读取执行过程）。对话本身仍在原来的聊天里，请到它所在的平台或沙盒查看；每一轮的处理过程可在「执行过程」页签查看。":
    "The records read here don't say which chat it came from (older records, an older Host, or an identity that can't read the process). The conversation itself is still in the original chat: open it on its platform or in the Sandbox. Open the \"Process\" tab to see how each turn was handled.",
  "选择聊天": "Choose a chat",
  "这个会话来自 {0} 段聊天。这里显示所选聊天的完整记录，也包括不属于这个会话的消息。":
    "This session comes from {0} chats. The full history of the chosen chat is shown here, including messages outside this session.",
  "这里显示「{0}」的完整记录，也包括不属于这个会话的消息。":
    "The full history of \"{0}\" is shown here, including messages outside this session.",
  "群聊与频道 {0} · 私聊 {1}": "Groups and channels {0} · Private {1}",
  "群聊与频道 {0} · 私聊 {1} · 其他 {2}": "Groups and channels {0} · Private {1} · Other {2}",
  "在本浏览器打开过": "Opened in this browser",
  "这里不显示定时任务的对话": "Scheduled task conversations aren't shown here",
  "定时任务按计划运行，Console 这里不显示它的对话内容；每一轮的处理过程可在「执行过程」页签查看，任务本身在「定时任务」页。":
    "Scheduled tasks run on their schedule, and the Console doesn't show their conversation here. Open the \"Process\" tab to see how each turn was handled; the task itself is on the \"Scheduled tasks\" page.",
  "查看执行过程": "View process",
  "回溯对话": "Rewind conversation",
  "对话起点": "Conversation start",
  "承接上文": "Continues previous message",
  "无法识别这个会话地址，请从左侧列表重新选择": "Could not recognize this conversation address. Please choose one from the list on the left.",
})
