import { translate } from '../i18n/locale.mjs'

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value : null
}

/** Build the read-only dry-run RPC request for a persistent schedule job. */
export function buildScheduleDryRunRequest(id) {
  return { type: 'schedule:run', id, dryRun: true }
}

function extractStringList(value) {
  if (!Array.isArray(value)) return []
  return value
    .map(item => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean)
}

function extractApprovalNotes(value, locale) {
  const t = (message, values) => translate(locale, message, values)
  if (typeof value === 'string' && value.trim()) return [value.trim()]
  if (Array.isArray(value)) return extractStringList(value)
  if (!isPlainObject(value)) return []
  const notes = []
  const status = nonEmptyString(value.status) ?? nonEmptyString(value.decision)
  if (status) {
    const statusLabels = {
      approved: t('自动审批通过'),
      denied: t('自动审批拒绝'),
      rejected: t('自动审批拒绝'),
      pending: t('需要人工确认'),
      ask: t('需要人工确认'),
      skipped: t('已跳过审批'),
    }
    const normalized = status.trim().toLowerCase()
    notes.push(Object.hasOwn(statusLabels, normalized) ? statusLabels[normalized] : status.trim())
  } else if (typeof value.approved === 'boolean') {
    notes.push(value.approved ? t('自动审批通过') : t('自动审批拒绝'))
  }
  const detail = nonEmptyString(value.reason)
    ?? nonEmptyString(value.summary)
    ?? nonEmptyString(value.note)
    ?? nonEmptyString(value.message)
  if (detail) notes.push(detail.trim())
  for (const extra of extractStringList(value.notes)) {
    if (!notes.includes(extra)) notes.push(extra)
  }
  return notes
}

/**
 * Parse the Host's response to `schedule:run` with `dryRun: true`.
 * Older Hosts that ignore `dryRun` and only return `{ success, id, runId }` are flagged as unsupported.
 */
export function readScheduleDryRunResult(data, locale = 'zh-CN') {
  const unsupportedMessage = translate(locale, '当前 Host 暂不支持定时任务试运行预览，请升级 Host 后重试。')
  if (!isPlainObject(data)) {
    return { ok: false, unsupported: true, error: unsupportedMessage }
  }
  const hasDryRunSignal = data.dryRun === true
    || data.previewOnly === true
    || data.deliveryPreview !== undefined
    || data.responseText !== undefined
    || data.text !== undefined
    || data.preview !== undefined
    || data.output !== undefined
    || data.rendered !== undefined
    || data.resolvedTools !== undefined
    || data.tools !== undefined
    || data.toolCalls !== undefined
    || data.unattendedApproval !== undefined
    || data.approval !== undefined
    || data.approvalNotes !== undefined
    || data.skipped !== undefined

  if (!hasDryRunSignal) {
    return { ok: false, unsupported: true, error: unsupportedMessage }
  }

  const text = nonEmptyString(data.responseText)
    ?? nonEmptyString(data.text)
    ?? nonEmptyString(data.preview)
    ?? nonEmptyString(data.output)
    ?? nonEmptyString(data.rendered)
    ?? nonEmptyString(data.message)
    ?? ''

  const tools = extractStringList(data.resolvedTools ?? data.tools ?? data.toolCalls)
  const unattendedApproval = extractApprovalNotes(
    data.unattendedApproval ?? data.approval ?? data.approvalNotes,
    locale,
  )
  const rawDuration = data.durationMs ?? data.duration_ms
  const durationMs = typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration >= 0
    ? rawDuration
    : undefined
  const skipped = data.skipped === true || data.status === 'skipped'
  const reason = nonEmptyString(data.reason)?.trim()

  return {
    ok: true,
    result: {
      text,
      tools,
      unattendedApproval,
      skipped,
      ...(reason ? { reason } : {}),
      ...(durationMs === undefined ? {} : { durationMs }),
    },
  }
}

/** Map a dry-run RPC failure to a clean operator message, detecting older Hosts. */
export function explainScheduleDryRunError(error, locale = 'zh-CN') {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const code = isPlainObject(error) && typeof error.code === 'string' ? error.code : ''
  const status = isPlainObject(error) && typeof error.status === 'number' ? error.status : undefined
  const lower = `${code} ${raw}`.toLowerCase()
  if (
    code === 'unsupported'
    || status === 404
    || status === 501
    || lower.includes('dryrun')
    || lower.includes('dry_run')
    || lower.includes('not supported')
    || lower.includes('unsupported')
    || lower.includes('unknown rpc')
    || lower.includes('不支持')
  ) {
    return translate(locale, '当前 Host 暂不支持定时任务试运行预览，请升级 Host 后重试。')
  }
  return raw.trim() || translate(locale, '试运行失败，请检查 Host 状态后重试。')
}
