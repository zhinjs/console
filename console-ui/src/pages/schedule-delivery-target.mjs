// Delivery-target fields of the schedules editor.
//
// The Host stores a schedule's delivery target in canonical `IMDeliveryTarget` form
// (zhinjs/zhin `normalizeImDeliveryTarget`): `{ channel, scene: { platform, endpointKey,
// sceneId, kind, senderId?, parent? }, threadId?, quoteId? }`. The legacy Console form
// names (`sceneType`, `botId`, …) are only read as fallbacks and are not stored, so the
// editor must read `scene.kind` or a private / channel target turns into a group one.

const nonEmpty = (value) => (typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined)
const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** The scene kind of a target object: canonical `scene.kind` first, legacy names as fallbacks. */
export function targetSceneKind(target) {
  if (!isRecord(target)) return undefined
  const scene = isRecord(target.scene) ? target.scene : undefined
  return nonEmpty(scene?.kind) ?? nonEmpty(scene?.sceneType) ?? nonEmpty(target.kind) ?? nonEmpty(target.sceneType)
}

/** The editor fields of a stored target (string `<platform>:<endpoint>:<kind>:<sceneId>` or object). */
export function readTargetFields(raw) {
  if (typeof raw === 'string') {
    const parts = raw.split(':')
    if (parts.length >= 4) {
      return {
        platform: parts[0] ?? '',
        accountId: parts[1] ?? '',
        sceneType: parts[2] || 'group',
        sceneId: parts.slice(3).join(':'),
      }
    }
    return { platform: '', accountId: '', sceneType: 'group', sceneId: raw }
  }
  if (isRecord(raw)) {
    const scene = isRecord(raw.scene) ? raw.scene : undefined
    return {
      platform: nonEmpty(scene?.platform) ?? nonEmpty(raw.platform) ?? '',
      accountId: nonEmpty(scene?.endpointKey) ?? nonEmpty(raw.botId) ?? nonEmpty(raw.endpointId)
        ?? nonEmpty(raw.selfId) ?? nonEmpty(raw.accountId) ?? '',
      sceneType: targetSceneKind(raw) ?? 'group',
      sceneId: nonEmpty(scene?.sceneId) ?? nonEmpty(raw.sceneId) ?? '',
    }
  }
  return { platform: '', accountId: '', sceneType: 'group', sceneId: '' }
}

const sameFields = (a, b) => a.platform === b.platform && a.accountId === b.accountId
  && a.sceneType === b.sceneType && a.sceneId === b.sceneId

/**
 * The `context.target` to save from the editor fields. Details the editor has no field for
 * (`scene.senderId`, `scene.parent`, `threadId`, `quoteId`) are kept from `original` while
 * the edited fields still name the same scene, so saving an unrelated change does not drop them.
 */
export function buildDeliveryTarget(fields, original) {
  const platform = fields.platform.trim()
  const accountId = fields.accountId.trim()
  const sceneType = fields.sceneType.trim() || 'group'
  const sceneId = fields.sceneId.trim()
  if (!platform && !accountId && !sceneId) return undefined

  const keep = isRecord(original) && sameFields(readTargetFields(original), { platform, accountId, sceneType, sceneId })
  const originalScene = keep && isRecord(original.scene) ? original.scene : undefined
  const sceneExtras = {}
  if (nonEmpty(originalScene?.senderId)) sceneExtras.senderId = originalScene.senderId
  if (isRecord(originalScene?.parent)) sceneExtras.parent = originalScene.parent
  const topExtras = {}
  if (keep && nonEmpty(original.threadId)) topExtras.threadId = original.threadId
  if (keep && nonEmpty(original.quoteId)) topExtras.quoteId = original.quoteId

  return {
    channel: 'im',
    platform,
    ...(accountId ? { botId: accountId, endpointId: accountId } : {}),
    sceneType,
    sceneId,
    ...(platform && accountId ? {
      scene: {
        platform,
        endpointKey: accountId,
        kind: sceneType,
        sceneType,
        sceneId,
        ...sceneExtras,
      },
    } : {}),
    ...topExtras,
  }
}
