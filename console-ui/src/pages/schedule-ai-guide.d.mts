export const ASSISTANT_SETTINGS_HREF: string
export interface ScheduleAiGuide {
  readonly description: string
  readonly action?: { readonly label: string; readonly to: string }
}
export function scheduleAiGuide(off: { readonly reason: string } | null | undefined, locale?: 'zh-CN' | 'en'): ScheduleAiGuide
