import type * as React from "react"
import { useCallback, useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { ArrowRight, CheckCircle2, Circle, X } from "lucide-react"
import { cn } from "@zhin.js/console-ui"
import { useI18n } from "../i18n"
import { useConsoleSession } from "../hooks/use-console-session"
import { useConsoleAccess } from "../hooks/use-console-access"
import { hasConsolePermission } from "../utils/console-access.mjs"
import { currentOnboarding } from "../utils/console-session.mjs"
import { apiFetch } from "../utils/auth"
import { CONSOLE_REST } from "../contracts/zhin-console"
import {
  SANDBOX_MESSAGED_STORAGE_KEY,
  SANDBOX_VISITED_STORAGE_KEY,
  buildOnboardingSteps,
  hasConfiguredAiModel,
  summarizeLiveChannels,
  type OnboardingStepId,
} from "../pages/onboarding/onboarding-model.mjs"

const DISMISSED_KEY = "zhin.console.onboarding.dismissed"

function readFlag(key: string): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(key) === "1"
  } catch {
    return false
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    if (typeof window === "undefined") return
    if (value) window.localStorage.setItem(key, "1")
    else window.localStorage.removeItem(key)
  } catch {
    // Storage may be unavailable in private browsing mode.
  }
}

export interface FirstRunChecklistProps {
  /** `endpoint.list` rows the dashboard already polls. */
  endpoints: readonly unknown[]
  /** False until the list has loaded (or when it cannot be read): saved progress is used meanwhile. */
  endpointsLoaded: boolean
  /** The list failed before it ever loaded: treated like a Host without counters. */
  endpointsUnavailable?: boolean
}

interface ChecklistStep {
  id: OnboardingStepId
  title: string
  description: string
  to: string
  done: boolean
  onSelect?: () => void
}

/**
 * Dashboard first-run checklist. Progress comes from the same model as the「开始使用」page
 * (`buildOnboardingSteps`): Host onboarding state plus live signals, so the two cards agree.
 */
export function FirstRunChecklist({
  endpoints,
  endpointsLoaded,
  endpointsUnavailable = false,
}: FirstRunChecklistProps): React.ReactElement | null {
  const i18n = useI18n()
  const session = useConsoleSession()
  const access = useConsoleAccess()
  const canReadAi = hasConsolePermission("agent.view", access)
  const canReadChannels = hasConsolePermission("endpoint.view", access)
  const [dismissed, setDismissed] = useState<boolean>(() => readFlag(DISMISSED_KEY))
  const [sandboxVisited, setSandboxVisited] = useState<boolean>(() => readFlag(SANDBOX_VISITED_STORAGE_KEY))
  const [sandboxMessaged, setSandboxMessaged] = useState<boolean>(() => readFlag(SANDBOX_MESSAGED_STORAGE_KEY))
  const [aiConfigured, setAiConfigured] = useState(false)

  const live = summarizeLiveChannels(endpointsLoaded ? endpoints : [])
  // No list permission or the list failed: the Host's counters are out of reach, so opening the Sandbox counts.
  const sandboxMessageCount = endpointsLoaded
    ? live.sandboxMessageCount
    : !canReadChannels || endpointsUnavailable ? null : undefined

  useEffect(() => {
    if (dismissed || !(sandboxMessageCount && sandboxMessageCount > 0)) return
    writeFlag(SANDBOX_MESSAGED_STORAGE_KEY, true)
    setSandboxMessaged(true)
  }, [dismissed, sandboxMessageCount])

  useEffect(() => {
    if (dismissed || !canReadAi) return
    const controller = new AbortController()
    let active = true
    Promise.all([
      apiFetch("/api/agent/inference", { cache: "no-store", signal: controller.signal })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      apiFetch(`${CONSOLE_REST.INTROSPECTION}/bindings?page=1&pageSize=1`, { cache: "no-store", signal: controller.signal })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ]).then(([inferenceBody, bindingsBody]) => {
      if (active && hasConfiguredAiModel(inferenceBody, bindingsBody)) setAiConfigured(true)
    })
    return () => {
      active = false
      controller.abort()
    }
  }, [dismissed, canReadAi])

  const handleDismiss = useCallback(() => {
    setDismissed(true)
    writeFlag(DISMISSED_KEY, true)
  }, [])

  const handleSandboxSelect = useCallback(() => {
    setSandboxVisited(true)
    writeFlag(SANDBOX_VISITED_STORAGE_KEY, true)
  }, [])

  if (dismissed) return null

  const progress = buildOnboardingSteps(currentOnboarding(session), {
    sandboxVisited,
    sandboxMessaged,
    sandboxMessageCount,
    sandboxInstalled: endpointsLoaded ? live.sandboxInstalled : undefined,
    aiConfigured,
    onlineChannelCount: endpointsLoaded ? live.onlineChannelCount : undefined,
  })
  const sandboxMissing = progress.steps.some((step) => step.needsInstall)
  const done = (id: OnboardingStepId) => progress.steps.some((step) => step.id === id && step.done)

  const steps: ChecklistStep[] = [
    {
      id: "sandbox",
      title: i18n.t("发第一条测试消息"),
      description: i18n.t("在内置 Sandbox 中直接向机器人发消息，验证对话与命令响应。"),
      // Without the Sandbox there is no chat page yet: the「开始使用」page installs it.
      to: sandboxMissing ? "/onboarding" : "/chat",
      done: done("sandbox"),
      onSelect: sandboxMissing ? undefined : handleSandboxSelect,
    },
    {
      id: "ai",
      title: i18n.t("配置 AI 模型与用途"),
      description: i18n.t("添加模型提供方并为对话、摘要等用途分配默认模型。"),
      to: "/ai?tab=models",
      done: done("ai"),
    },
    {
      id: "channel",
      title: i18n.t("接入一个聊天平台"),
      description: i18n.t("启用并连接 QQ、Telegram、Discord 等真实平台端点。"),
      to: "/plugins?tab=marketplace",
      done: done("channel"),
    },
  ]

  const { completedCount, totalCount, progressPercent } = progress

  return (
    <section
      aria-label={i18n.t("快速上手 · 3 步跑通你的机器人")}
      className="console-glass-card p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">
              {i18n.t("快速上手 · 3 步跑通你的机器人")}
            </h2>
            <span className="console-glass-pill px-2.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
              {i18n.t("{0}/{1} 已完成", [completedCount, totalCount])}
            </span>
          </div>
          <p className="text-[length:var(--console-text-label)] text-muted-foreground">
            {i18n.t("按顺序完成基础校验，几分钟内把机器人带到可用状态。")}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/tasks"
            className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background/70 px-2.5 py-1 text-xs font-medium text-foreground/85 no-underline transition-colors hover:border-foreground/20 hover:bg-foreground/[0.04] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 dark:border-white/10 dark:bg-white/[0.04] dark:hover:bg-white/[0.08]"
          >
            <span>{i18n.t("探索场景向导")}</span>
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={handleDismiss}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <span>{i18n.t("不再提示")}</span>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        role="progressbar"
        aria-valuenow={completedCount}
        aria-valuemin={0}
        aria-valuemax={totalCount}
        aria-label={i18n.t("上手进度")}
        className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-foreground/[0.06] dark:bg-white/[0.08]"
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-[hsl(var(--console-chart-1))] to-[hsl(var(--console-chart-2))] transition-[width] duration-300 ease-out"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <ol className="mt-4 divide-y divide-border/50 overflow-hidden rounded-[16px] border border-white/75 bg-white/45 dark:border-white/10 dark:bg-white/[0.03]">
        {steps.map((step, index) => (
          <li key={step.id}>
            <Link
              to={step.to}
              onClick={step.onSelect}
              className={cn(
                "group flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-white/[0.06]",
                index === 0 && "rounded-t-[15px]",
                index === steps.length - 1 && "rounded-b-[15px]",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                  step.done
                    ? "bg-primary/10 text-primary"
                    : "bg-foreground/[0.04] text-muted-foreground/70 dark:bg-white/[0.06]",
                )}
              >
                {step.done ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <Circle className="h-4 w-4" />
                )}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "text-[length:var(--console-text-body)] font-medium",
                      step.done ? "text-muted-foreground line-through decoration-border" : "text-foreground",
                    )}
                  >
                    {step.title}
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground sm:truncate">
                  {step.description}
                </p>
              </div>

              <ArrowRight
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-muted-foreground/60 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-foreground"
              />
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}
