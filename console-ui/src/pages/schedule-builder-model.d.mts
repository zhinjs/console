export type VisualFrequency = 'daily' | 'workday' | 'weekly' | 'monthly' | 'hourly' | 'custom'

export interface VisualScheduleState {
  frequency: VisualFrequency
  time: string
  minute: number
  weekdays: number[]
  dayOfMonth: number
}

export interface ScheduleTemplateDefinition {
  readonly id: 'daily-briefing' | 'group-health-check' | 'friday-summary'
  readonly pillLabelKey: string
  readonly labelKey: string
  readonly actionKind: 'agent'
  readonly scheduleKind: 'solar' | 'workday'
  readonly visual: Readonly<VisualScheduleState>
  readonly cronExpression: string
  readonly promptKey: string
}

export interface ScheduleTemplateDraft {
  actionKind: 'agent'
  scheduleKind: 'solar' | 'workday'
  label: string
  cronExpression: string
  prompt: string
  visual: VisualScheduleState
}

export declare const VISUAL_FREQUENCIES: ReadonlyArray<{ readonly value: VisualFrequency; readonly labelKey: string }>
export declare const WEEKDAY_OPTIONS: ReadonlyArray<{ readonly value: number; readonly shortKey: string; readonly labelKey: string }>
export declare const DEFAULT_VISUAL_SCHEDULE: Readonly<VisualScheduleState>
export declare const SCHEDULE_TEMPLATES: ReadonlyArray<ScheduleTemplateDefinition>

export declare function parseTimeString(time: string, fallbackHour?: number, fallbackMinute?: number): { hour: number; minute: number }
export declare function formatTimeString(hour: number, minute: number): string
export declare function buildCronFromVisual(
  visual: VisualScheduleState,
  fallbackCron?: string,
  fallbackScheduleKind?: 'solar' | 'workday' | 'freeDay' | 'holiday' | 'lunar',
): { cronExpression: string; scheduleKind: 'solar' | 'workday' | 'freeDay' | 'holiday' | 'lunar' }
export declare function parseCronToVisual(cronExpression: string, scheduleKind?: string): VisualScheduleState
export declare function describeSchedule(cronExpression: string, scheduleKind?: string, locale?: 'zh-CN' | 'en'): string | null
export declare function buildTemplateFormDraft(templateId: string, locale?: 'zh-CN' | 'en'): ScheduleTemplateDraft | null
