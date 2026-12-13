export function describeCron(expression: string, locale?: 'zh-CN' | 'en'): string | null
export function relativeUntil(timestamp: number | null | undefined, now?: number, locale?: 'zh-CN' | 'en'): string | null
export type FormScheduleKind = 'solar' | 'lunar' | 'workday' | 'freeDay'
export const FORM_SCHEDULE_KINDS: readonly FormScheduleKind[]
export function scheduleKindOptions(locale?: 'zh-CN' | 'en'): Array<{ value: FormScheduleKind; label: string; hint: string }>
export function describeSchedule(kind: string | undefined, expression: string, locale?: 'zh-CN' | 'en'): string | null
export function calendarLabel(kind: string | undefined, locale?: 'zh-CN' | 'en'): string | undefined
