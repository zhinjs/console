# Zhin Console 设计规范

页面样式与交互写法以本文为准。它取代了原来的液态玻璃设计稿、外观与主题说明和重构排版规范（三份互相矛盾，已删除）。组件库的底层规则见 zhinjs/zhin ADR 0063；令牌的实际取值见 `client/style.css`，本文不重复抄数值表。

## 1. 视觉：页面和外壳是同一种材质

外壳（侧栏、顶栏）是样板，页面向外壳靠。六条规则：

1. **面板**：页面级面板（`Card`、`console-card`、`console-glass-card`）与侧栏、顶栏用同一套圆角（`--console-card-radius`，18px）、细边（`--console-line`）和阴影（`--console-card-elevation`）。面板里的分组用浅灰底（`bg-sunken`），不加边框和阴影，不套第二层白卡片。
2. **选中态**：全站只有一种，浅青底 `--console-primary-soft` 加青字 `--console-brand-text`，需要边时用 `--console-primary-line`。导航、页签、分段控件、筛选胶囊、列表选中行都一样。
3. **对齐**：桌面宽度下，内容左右边与顶栏对齐（`.console-main-inner` 已处理），页面不再自己加左右边距。
4. **页头**：所有页面用同一种页头，标题是 `console-page-title`（22px、600）。总览的标题旁多一个状态徽标，因此自己写页头，但标题类相同。
5. **按钮**：一屏最多一个实心主按钮（`variant="primary"`），留给这一页的主要动作；空状态里重复的动作用次要按钮。次要按钮是白底细边（`secondary` / `outline`）。危险动作用 `destructive`。
6. **提示条**：白底加彩色图标（`Banner`）；没有图标的警告 `Alert` 用警告色边。只有危险提示保留红底。

聊天工作区（`im-workspace.css`、`.im-layout`）是例外：它按 QQ 桌面版的习惯单独设计，公共样式改动不能影响它。

### 颜色

- 只写角色，不写色值，也不写 Tailwind 色阶：

| 用途 | Tailwind 类 | CSS |
|---|---|---|
| 面板 / 面板内分组 | `bg-surface` / `bg-sunken` | `--console-surface` / `--console-sunken` |
| 正文 / 次要文字 | `text-ink` / `text-muted-foreground` | `--console-ink` / `--console-muted` |
| 细边 | `border-border` | `--console-line` |
| 选中 | `bg-primary-soft text-brand-text border-primary-line` | `--console-primary-soft` 等 |
| 成功 / 警告 / 危险 | `bg-ok-bg text-ok`、`bg-warn-bg text-warn`、`bg-danger-bg text-danger` | `--console-ok` / `-warn` / `-danger` |

- 令牌会随主题切换，不需要再写一份 `.dark` 规则或 `dark:` 类。
- 正常状态保持中性，颜色只用来提示需要注意的事。状态不用图表色，图表不用状态色。
- 类别色按固定对应表：1 聊天账号与适配器、2 插件、3 模型与 Agent、4 会话与消息、5 定时任务与时间（`--console-tint-N` / `--console-accent-N`）；实例、运维、访问控制用中性色。
- Console 自己定义的令牌用 `--zc-` 前缀；`--console-` 留给 `@zhin.js/ui`。

### 圆角、间距、字号

- 圆角、间距、字号、阴影、动效都用令牌的档位。圆角：按钮和输入框 `--console-control-radius`（组件自带），列表行和小块 `--console-radius-2`（`rounded-sm`），分组 `--console-radius-3`（`rounded-md`），面板 `--console-card-radius`。
- 数字（百分比、用量、时长、时间）加 `tabular-nums`。身份（适配器别名、账号 ID、会话 ID、范围键）用等宽字体，超长截断并保留 `title`。
- 徽标文字不小于 11px，正文不小于 13px。
- 未知或 Host 没有返回的数值显示 `—` 或省略该行，不要显示假的 `0`。

### 自动检查

- `pnpm lint:css`：间距、字号、圆角、阴影、动效和 `@media` 断点（规则来自组件库）。
- `tests/style-roles.test.mjs`：页面和组件里不能出现 Tailwind 色阶、写死的色值或任意圆角；例外逐条写在该文件里并注明原因。
- `tests/page-shell-style.test.mjs`：面板、选中态、对齐与外壳一致。

## 2. 外壳与断点

外壳由 `layouts/dashboard.tsx` 和 `shell.css` 组成：左侧悬浮侧栏（可收起为图标栏），右侧顶栏下方是页面内容。两者四周留 `--console-space-3`。菜单的分组与排序来自 `navigation-taxonomy.ts`，可见性由 `canSeeRoute` 判断，在 `layouts/dashboard.tsx` 里组装；不要在别处另排菜单。「开发者工具」分组默认隐藏，由侧栏底部的开发者模式开关控制；隐藏的页面仍可用地址和快速跳转打开。

| 断点 | 布局 |
|---|---|
| 小于 48rem（768px） | 手机：单列，侧栏在抽屉里，页面控件高 44px（顶栏图标除外），页签横向滚动，详情用底部抽屉 |
| 48rem 到 64rem | 悬浮侧栏加顶栏；顶栏收起上级面包屑，搜索只留图标 |
| 64rem（1024px）及以上 | 悬浮侧栏加完整顶栏 |

- 页面和组件按自己的容器宽度换布局（`@container console (…)`），`@media` 只用于 `stylelint.config.mjs` 列出的外壳文件。
- 任何页面在 320px 宽下都不能出现横向滚动条；宽表格放进可滚动容器，或在手机上改成卡片。
- 改页面样式要看 1440、768、390 三个宽度，以及浅色和深色。预览方法见 [lightweight-ui-refresh.md](lightweight-ui-refresh.md)。

### 底部日志面板

`LogPanel`（`components/log-panel/`，外壳挂一次）是全局浮层里唯一的非模态面板：任何页面都能打开它看实时日志，不打断手上的事。
- 入口：顶栏图标按钮（`aria-expanded` / `aria-controls`）、快捷键 Ctrl `（两个平台都用 Ctrl：⌘` 是 macOS 切换窗口；不与 Ctrl/⌘ K 冲突，快速跳转的动作与页脚写明了它）、快速跳转的「打开日志面板」，以及页面里的 `openLogPanel({ q, adapter, endpoint, level })`（`useLogPanel()` 同时给出 `available`）。页面里「去日志页看看」的链接，只要留在当前页更好（正在扫码登录、填写配置、只存在内存里的确认记录），就改成打开面板并带上筛选；没有面板时保留原来的 `/logs?q=` 链接。
- 内容是与 `/logs` 相同的 `LogViewer`（`pages/logs/LogViewer.tsx`）：筛选由外部控制（`params` + `onParamsChange`）。`/logs` 传地址栏的参数，面板传自己的状态（`log-panel-store.mjs`），**绝不改当前页面的地址**；面板标题栏的「在日志页打开」带着同一组筛选去 `/logs`。上次的筛选与高度记在 localStorage（读写都 try/catch，读不到用默认值）。
- 面板用紧凑排版（`pages/logs/LogPanelWorkbench.tsx`，`/logs` 页仍是 `LogWorkbench`）：范围只在标题栏显示为一个标签（标识 + 「打开对象页」图标 + 清除），按文本匹配的说明放在标签的提示里，不再显示范围条；一行工具栏（搜索、级别、跟随最新、刷新 / 来源 / 更多三个图标按钮，每页条数与日志维护在「更多」里）；每条日志一行约 28px（等宽时间 · 级别图标 · 来源 · 截断的消息，完整消息在提示里，点击或回车在旁边打开事件详情）；没有「历史事件」区块标题，条数与翻页在一行约 32px 的页脚。默认 360px 高时 1440 宽下至少显示 8 行。
- 宽屏：停靠在底部、占满内容宽度，**非模态**——没有遮罩，页面不 `inert`，没有焦点陷阱；页面底部让出面板高度（`--zc-log-panel-reserve`，toast 也随之上移），最后几行照样能滚到。上边缘拖动条 `role="separator"` 可拖、可用 ↑ / ↓（Shift 加大步长）/ Home / End 调整，180px 到视口 80%。打开时焦点移进面板，关闭时回到打开它的控件（用户已把焦点移到页面别处时不抢）；Esc 只在焦点位于面板内、且没有内层弹层先消费时关闭。
- 手机（<768px）：模态底部抽屉，遮罩 + 页面与外壳 `inert`，没有拖动条。`prefers-reduced-motion` 下不做滑入动画。
- 只对能看 `/logs` 的身份出现（`ROUTE_PERMISSIONS['/logs']`，即 `status.view`）：按钮、快捷键、快速跳转动作与页面里的「查看日志」一起隐藏。只在打开时挂载 `LogViewer`，关闭即停止轮询；在 `/logs` 页上面板不显示（按钮禁用），两个查看器不会同时轮询同一个接口，离开 `/logs` 后面板回来。标签页隐藏时轮询跳过请求。

## 3. 显示模式

主题只改变当前浏览器的呈现。用户菜单里的「显示模式」有浅色、深色、跟随系统（默认）三项；没有配色选择。

- 浅色 `<html class="light">`，深色 `<html class="dark">`，跟随系统 `<html data-theme="system">` 并同步写入解析后的 `.light` / `.dark`。
- `client/index.html` 的早期脚本在绘制前设置模式，避免闪现错误主题。`<meta name="theme-color">` 等于页面底色：浅色 `#F7F9FB`，深色 `#0B1219`（`theme/index.ts` 的 `THEME_COLORS`）。
- 只保存一个经过校验的值 `theme`；无效值回到默认，浏览器阻止存储时本次页面仍可切换，同一浏览器的其他标签页会同步。
- 相关测试：`tests/theme-runtime.test.mjs`、`tests/theme-controls.test.mjs`、`tests/visual-foundation.test.mjs`。

## 4. 信息架构：四级对象树

主干是 `全局 ─ 适配器 ─ 账号 ─ 会话`（zhinjs/zhin ADR 0050 / 0055 / 0056）。每个对象只有一个页面，所有关于它的内容都放在这一页的页签里。

| 层级 | 路由 | 页签（顺序固定，见 `SCOPE_TABS`） |
|---|---|---|
| 全局 | `/scope` | 概览（全部账号）· 功能（功能矩阵）· 角色 · 记录 |
| 适配器 | `/scope/:adapter` | 概览（账号与连接管理）· 功能 · 角色 · 记录 |
| 账号 | `/scope/:adapter/:endpoint` | 概览（会话列表）· 聊天 · 接入 · 功能 · 角色 · 记录 |
| 会话 | `/scope/:adapter/:endpoint/:conversation` | 概览 · 聊天 · 功能 · 角色 · 记录 |

- 会话段是 `<kind>:<id>` 整体 URI 编码（`kind` 为 `group` / `private` / `channel`）。Host 解析键 `<alias>/<endpointId>/<kind>:<id>` 只转义 `%`→`%25` 与 `/`→`%2F`，由 `scopeKey()` 生成，页面不要自己拼。
- 链接一律用 `scopeHref(scope, tab)`，或 `adapterHref` / `endpointHref` / `conversationHref`（`console-routes.mjs`）。`概览` 是默认页签，不写进 URL。
- 页面读取当前对象用 `parseScopePath(location.pathname)`，不用 `useParams`：路由器会把解码后的 `%2F` 变回 `/`，含 `%2F` 的 ID 会读错。
- 旧路由只做隐藏重定向（`LEGACY_ROUTE_REDIRECTS`），书签不失效。新增重定向时同步补 `tests/console-routes.test.mjs`。
- 功能矩阵 `/features` 保留为总览入口；插件详情只讲插件本身，「在哪开了」链到对象树，不再重复列表。

## 5. 页头

对象页的页头由 `ObjectPageLayout` 统一渲染，页面不要再放 `PageHeader` 或「返回」按钮：

1. 面包屑 `ScopeBreadcrumb`：每一级带层级名（适配器 / 账号 / 群聊…），祖先可点；全局页不显示。
2. 标题行：图标、显示名（没有就用 ID）、层级徽标、平台徽标、状态徽标（在线 / 离线 / 有覆盖 / 已锁定）。
3. 一句话说明（这一页能做什么）。
4. 完整身份 `qq / bot-1 / group:123`，旁边复制按钮复制 Host 范围键。
5. 右侧动作：页面自己的动作（刷新、打开聊天）+ 固定的「切换范围」`ScopePicker`。切换范围只改变查看对象，不授予权限，选择器底部写明这一点。

非对象页（运维、访问控制等）继续用 `PageShell` + `PageHeader`，标题与说明的写法相同；这些页的面包屑（区 › 页面）由外壳画在页头上方，页面不要自己再放。

## 6. 页签

- 页签由层级决定（`SCOPE_TABS`），页面只提供各页签的内容 `panels`；不要在页签内容里再套一层 Tabs 作为主导航。
- 当前页签写在 `?tab=`，切换用 `replace`，不产生历史记录；无效值回到概览。
- 无权限的页签仍然显示（带锁图标），内容是 `StatusState kind="forbidden"` 并列出需要的权限（`SCOPE_TAB_PERMISSIONS`）。不要悄悄隐藏。
- 只挂载当前页签，离开即卸载；需要保留草稿的页签自己用未保存修改守卫。页签里的写操作回执给 `useActionReceipt({ persistKey })`（范围 + 动作，如 `feature:adapter:qq:ai`），回执存在模块级 store（`components/action-receipt-store.mjs`），切走页签时请求照样落到回执里，切回来恢复「提交中 / 结果未知」，不会重新放开按钮；`submit` / `verify` 从 `plan.payload` 读要写什么，不读组件 ref。
- 页签权限在本对象上检查（`scopeTabAllowed`）：适配器 / 账号级绑定（`/auth/me` 的 `bindings`，只含 `CONSOLE_SCOPED_PERMISSIONS`）在其下的对象有效，会话算作它的账号；页内按钮用 `hasConsolePermission(name, access, scopePermissionTarget(scope))`。
- 「聊天」页签铺满（`flushTabs`），工作区放在 `.console-object-chat` 容器里，有固定工作高度。

## 7. 列表与详情

- 列表用表格（`Table`）或卡片网格（`console-resource-list`）；每行的主名称本身就是去对象页的链接，右侧最多两个次要动作（如「聊天」「功能」）。
- 有搜索时放在列表上方，输入停顿 300ms 后再查询；筛选用 `aria-pressed` 的按钮组或复选框。
- 分页用「加载更多」，不要页码。
- 单条明细（成员、消息诊断、权限解释）在宽屏放右侧检查器，在手机放底部抽屉。

## 8. 表单分组

- 一组相关字段放进一个 `ObjectSection`（标题 + 一句说明 + `Card`），字段标签在上、输入在下；宽屏可一行多列（`md:grid-cols-…`），手机一列。
- 只读字段（例如账号层的适配器）用禁用输入并说明原因，不要藏起来。
- 继承关系写清楚：每个可覆盖字段显示来源（全局 / 适配器 / 账号 / 会话），被上级锁定的显示锁和锁定层级的链接（`FeatureLockNote`）。
- 保存与生效分开呈现：保存回执说明已写入，生效状态另行显示。

## 9. 写操作与危险操作：ActionReceipt

所有写操作走 `useActionReceipt` + `<ActionReceipt>`：

```
准备（列出要改什么）→ 确认（危险操作再确认一次）→ 提交 → 成功 / 部分失败 / 结果未知 / 未执行
```

- `prepare(plan)`：`title` 写清动作与对象（「授予 管理员：qq / 10001」），`changes` 逐条列出变化，危险操作 `danger: true`。
- 提交中不能取消、不能重复提交；按钮在提交期间禁用。
- **结果未知**（超时、断连、读不出的答复、网关 504 `instance_timeout` / 502 `instance_error` 且 `requestOutcome: 'unknown'`）：只提供「核对当前状态」（`verify`，只读重新读取），绝不自动或手动重放写操作。回执不能关闭、取消，也不能被新的 `prepare` 覆盖；核对确认已生效 → 成功，确认未生效 → 未执行，用户点「放弃并重新开始」才回到空闲。
- 页面的写按钮统一用 `receiptBlocksActions(receipt.state)` 判定忙碌（待确认、提交中、核对中、结果未知都算），不要自己枚举阶段。
- 危险操作的「确认执行」把「取消」放在前面并聚焦，且出现后 `CONFIRM_GUARD_MS`（400ms）内忽略确认，双击或连按回车不会越过二次确认。
- 已发布 SDK 的 `sendRequest` 丢掉 Host 的 `code`、`requestOutcome`、`lockedBy` 与 `Retry-After`，并把超时、断网、非 JSON 答复都报成 `MessageError('REST request failed')`；`requestConsole` 经 `utils/rpc-reply-capture.mjs` 记录答复，把这些放回 `error.details`。
- **未执行**（Host 明确拒绝：权限、校验、冲突、锁定，或 503 `instance_unavailable` 的 `not-dispatched`）：显示原因，可以重新准备。
- **网关事务**（插件全局启停 `feature.set-enabled` `level: 'global'` / `plugin:set-enabled`，需要 `plugin.manage`；停止实例 → 写入 `disable_plugins` → 启动，失败回滚）：经 `use-global-plugin-switch.ts` 用 `apiFetch` 发送，不受 SDK 10 秒超时限制。500 `transaction_failed` = 未执行（已自动回滚），500 `rollback_failed` = 失败、回滚未完成（链到「实例」页），`gateway-required`（`--standalone`）= 说明用 `zhin start` 或 `zhin enable / zhin disable`；`statusFromError` 读成 `kind: 'error'` + `transaction`，`failedPhase` 与 `logTail` 放在「技术详情」里。
- 回执就地显示在发起操作的控件附近，直到用户关闭；toast 只用于不需要追踪结果的轻提示。
- 删除、撤销、全局停用等不可逆或影响面大的操作必须 `danger: true`；删除类再要求输入名称的，沿用现有 `confirm-dialog`。
- **读不准就不写**（console#152，群聊插话的「只观察」）：页面只有在拿到证据时才判断实例版本——旧实例要同时满足「`/agent/inference/ambient-judge` 不存在」和「`plugin.root.ambient` 读到了且没有 `judgeChain`」。其他情况一律按「未知」处理：模式选项整张卡片禁用，不写模式，只允许关闭或缩小插话范围（删群、所有群改成指定群、调低次数），并给出「重新读取」。这是有意的保守取舍：没有 `ambient:read` 的身份读不到插话状态，在旧实例上也会落到「未知」，因此不能切换「只观察 / 主动参与」，需要有该权限的账号来改。

## 10. 空态与错误态：StatusState

一种情况只有一种说法，统一用 `<StatusState>`（`kind` 或 `error` 二选一；`error` 由 `statusFromError` 解析 `ConsoleTransportError` 的 `details.serverCode`、`code` 与文本）：

| kind | 何时 | 动作 |
|---|---|---|
| `empty` 无数据 | 读取成功但没有内容 | 说明内容从哪来、怎么产生；可给一个去创建的入口 |
| `forbidden` 无权限 | 403 / `forbidden` / 「没有 … 权限」 | 列出需要的权限；不要显示重试 |
| `not-installed` 未安装 | 所需插件或适配器不存在 | 去插件市场 |
| `unsupported` 需要新版 Host | `Unknown RPC type` | 说明升级后会出现什么 |
| `locked` 已锁定 | 409 `locked` + `lockedBy` | 「查看上级设置」链到锁定层级 |
| `conflict` 内容已被修改 | 409 `conflict` / 写结果 `status: 'conflict'` | 重新读取后再决定，不自动覆盖 |
| `database-busy` 数据库忙 | 503 `database_busy`（Retry-After） | 显示建议等待秒数与重试 |
| `instance-unavailable` 实例不可用 | 503 `instance_unavailable`、504 `instance_timeout`、502 `instance_error` | 「查看实例」；全局横幅负责倒计时与自动重试 |
| `needs-configuration` 需要配置 | 结果带 `needsConfiguration` / `missingEnv` | 打开配置表单 |
| `disconnected` 断连 | 网络失败、连接断开 | 恢复后自动重读 |
| `unknown` 结果未知 | 写请求超时或断连 | 只读核对，不重放 |
| `error` 失败 | 其他 | 重试 + 技术详情折叠 |

写法要求：

- 标题说状态（「已锁定」），正文说原因和下一步（「已在适配器层禁用，这一层不能修改」），一到两句，不写「出错了」「未知错误」。
- 原始错误文本只放在「技术详情」折叠里。
- 读取 Host 数据的页面都要订阅 `useInboxCacheScope()`，并用请求序号丢弃过期的异步答复：切换 Host 或登录身份后立刻清掉旧数据。
- 加载中用骨架（`Skeleton`），不要把「暂无数据」当加载态；读取失败不能显示成空列表。
- 实例不可用时，全局横幅（`InstanceUnavailableBanner`，挂在 shell）显示 Retry-After 倒计时、自动重试与「查看实例」入口，恢复后自动消失。横幅不遮挡页面：访问控制、实例、终端等网关页继续可用。页面自身只需在对应区块显示 `instance-unavailable`，不要整页拦截。

## 11. 文案与国际化

- UI 文案中文为主，所有界面文字走 `i18n.t('…')`；标签表（如页签名、状态文案）写成作者原文常量，渲染时 `i18n.t(label)`。
- 每个新词条在 `console-ui/src/i18n/messages.en*.mjs` 补英文；删掉不再使用的旧词条（`tests/localization.test.mjs` 双向检查）。
- 术语：聊天账号（不是「渠道」「机器人管理」）、适配器、会话、功能、聊天角色（所有者 / 管理员 / 受信任）、范围。

## 12. 组件速查

| 组件 | 位置 | 用途 |
|---|---|---|
| `ObjectPageLayout` / `ObjectSection` / `useScopeTab` | `scope/ObjectPageLayout.tsx` | 对象页框架、页签内区块、读写当前页签 |
| `ScopeBreadcrumb` / `ScopePicker` | `scope/` | 四级面包屑与范围切换 |
| `scope-tree.mjs` | `scope/` | 路由、解析键、面包屑、页签与权限表、选择器模型 |
| `ChatRolesPanel` / `chat-roles-model.mjs` | `scope/` | 角色页签（`chat-roles.list|grant|revoke`） |
| `StatusState` / `status-state-model.mjs` | `components/` | 统一状态与错误解析 |
| `ActionReceipt` / `useActionReceipt` / `action-receipt-model.mjs` | `components/` | 写操作回执 |
| `InstanceUnavailableBanner` / `utils/instance-availability.mjs` | shell | 实例不可用横幅 |
| `LogPanel` / `LogPanelButton` / `useLogPanel` / `openLogPanel` | `components/log-panel/` | 底部日志面板（shell）；`LogViewer`（`pages/logs/`）是它与 `/logs` 共用的查看器 |
| `useAttention` / `attention-model.mjs` / `AttentionBadge` | `pages/attention/` | 「需要你处理」：`attention.list` 的共享读取（30 秒、聚焦与推送事件防抖刷新；旧 Host 回退到 Console 推断），本浏览器内的「稍后提醒」/「忽略」，首页区块、`/attention` 页与顶栏角标共用 |
| `LoginFlowSection` / `LoginFlowCard` / `ChallengePanel` / `useLoginFlow` / `login-flow-model.mjs` | `pages/scope/` | 账号「接入」页签的登录卡片（zhinjs/zhin ADR 0058）：步骤时间线、按描述符渲染的挑战（引导清单自动勾选、复制并打开、书签小程序、链接二维码、托管滑块辅助页弹窗）、`login.submit { wait: true }` 回执；旧 Host（`login.flow.list` 未知或 403）退回 `LoginTaskCard`。`login-assist-helpers.mjs` 与 core 的 `parseLoginTicket` / 验证码辅助页函数逐字节一致，`qr-code.mjs` 是零依赖的二维码编码器 |
| `scripts/ui-preview-host.mjs` | 本地 | 合成数据的只读 Host，用于截图（`UI_PREVIEW_ORIGIN` 可加允许的来源；`UI_PREVIEW_ATTENTION=empty` / `legacy` 模拟没有待办 / 旧 Host；`UI_PREVIEW_LOGIN=flows` 打开登录流程演示账号（`scripts/ui-preview-login.mjs`：扫码、滑块 + 辅助页、设备锁 + 短信、身份验证、失败、频率限制、结果待确认），否则 `login.flow.*` 按旧 Host 回答；`UI_PREVIEW_ACCESS=viewer` 只读身份；`UI_PREVIEW_AMBIENT=legacy` 按 ADR 0066 之前的实例回答插话判断，`UI_PREVIEW_AMBIENT=unknown` 让插话判断与插话状态都读取失败；`UI_PREVIEW_JUDGE_TODAY=0` 让插话判断用量按 zhin 第 48 批之前的实例回答：有 `judgeDaily`、没有 `judgeToday`；Token 用量默认按 zhin 第 58 批回答（`byAgent` / `byPurpose` / `previous` / `shortKey` 等），`UI_PREVIEW_USAGE=legacy` 按之前的实例回答：没有这些字段、忽略 `compare`） |
