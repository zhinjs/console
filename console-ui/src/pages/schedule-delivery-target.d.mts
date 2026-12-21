export interface ScheduleTargetFields { platform: string; accountId: string; sceneType: string; sceneId: string }
/** Canonical `scene.kind` first; `scene.sceneType` / `kind` / `sceneType` only as fallbacks. */
export function targetSceneKind(target: unknown): string | undefined
/** Editor fields of a stored delivery target (object or `<platform>:<endpoint>:<kind>:<sceneId>`). */
export function readTargetFields(raw: unknown): ScheduleTargetFields
/** `context.target` to save; keeps sender / parent / thread / quote of `original` while it names the same scene. */
export function buildDeliveryTarget(fields: ScheduleTargetFields, original?: unknown): Record<string, unknown> | undefined
