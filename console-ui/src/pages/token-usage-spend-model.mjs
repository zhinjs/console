import { translate } from '../i18n/locale.mjs'

/** 按客户核算的 AI 花费（zhinjs/zhin#1723，`plugin.root.ai-spend`）。纯函数：不读时钟、不发请求。 */
export const SPEND_METHOD = 'ai-spend'
export const SPEND_RANGES = Object.freeze([
  { value: 'period', label: '本周期' },
  { value: 'last-month', label: '上个月' },
  { value: '7', label: '最近 7 天' },
  { value: '30', label: '最近 30 天' },
  { value: '90', label: '最近 90 天' },
])
/** 用到上限的这个比例开始提醒，与 Host 的日志警告一致。 */
export const SPEND_WARN_RATIO = 0.8

const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const isAmount = value => typeof value === 'number' && Number.isFinite(value) && value >= 0
const isDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
const COUNTS = ['cost', 'tokens', 'inputTokens', 'outputTokens', 'cacheReadTokens', 'images', 'calls', 'estimatedCalls', 'unpricedCalls']

function assertShape(valid, locale) {
  if (!valid) throw Object.assign(new Error(translate(locale, '实例返回的花费数据格式不对，请确认实例版本。')), { name: 'SpendReportError' })
}
const isTotals = value => isPlainObject(value) && COUNTS.every(key => isAmount(value[key]))
const isUse = value => isPlainObject(value) && isAmount(value.cost) && isAmount(value.tokens)
  && [value.maxCost, value.maxTokens].every(limit => limit === undefined || isAmount(limit))
const isModels = value => Array.isArray(value) && value.every(row => isTotals(row) && typeof row.service === 'string' && typeof row.model === 'string')

export function validateSpendReport(data, locale = 'zh-CN') {
  assertShape(isPlainObject(data) && typeof data.enabled === 'boolean', locale)
  if (!data.enabled) return { enabled: false }
  assertShape(typeof data.currency === 'string' && typeof data.timeZone === 'string' && (data.period === 'day' || data.period === 'month'), locale)
  for (const range of [data.range, data.currentPeriod]) assertShape(isPlainObject(range) && isDay(range.from) && isDay(range.to), locale)
  assertShape(isTotals(data.total) && isUse(data.current) && Array.isArray(data.customers) && isTotals(data.unassigned)
    && isModels(data.unassigned.models) && Array.isArray(data.unassigned.sources), locale)
  for (const row of data.customers) {
    assertShape(isTotals(row) && typeof row.id === 'string' && typeof row.name === 'string' && isUse(row.current) && isModels(row.models), locale)
  }
  for (const row of data.unassigned.sources) assertShape(isTotals(row) && typeof row.source === 'string', locale)
  return data
}

const shiftDays = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/** 选中范围对应的请求参数；`today` 是实例按 `ai.budget` 时区给出的今天。 */
export function spendRangeInput(value, today) {
  if (value === 'last-month') {
    const to = shiftDays(`${today.slice(0, 7)}-01`, -1)
    return { from: `${to.slice(0, 7)}-01`, to }
  }
  const days = Number(value)
  return Number.isInteger(days) && days > 0 ? { from: shiftDays(today, 1 - days), to: today } : {}
}

/** `¥12.30`；不是标准币种代码时写成 `12.30 点数`。不足一分的金额多留几位，不显示成 0。 */
export function formatMoney(value, currency, locale = 'zh-CN') {
  const digits = value > 0 && value < 0.01 ? { minimumFractionDigits: 2, maximumFractionDigits: 6 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'narrowSymbol', ...digits }).format(value)
  } catch {
    return `${new Intl.NumberFormat(locale, digits).format(value)} ${currency}`
  }
}

/** 本周期用掉了多少：金额和 token 两种上限取用得更多的一个；没有上限时为 null。 */
export function spendLimitUse(current) {
  const uses = [
    ...(current.maxCost ? [{ kind: 'cost', used: current.cost, limit: current.maxCost }] : []),
    ...(current.maxTokens ? [{ kind: 'tokens', used: current.tokens, limit: current.maxTokens }] : []),
  ].map(use => ({ ...use, ratio: use.used / use.limit })).sort((left, right) => right.ratio - left.ratio)
  if (!uses.length) return null
  const { ratio } = uses[0]
  return { ...uses[0], tone: ratio >= 1 ? 'danger' : ratio >= SPEND_WARN_RATIO ? 'warning' : 'primary' }
}

/** 客户、未归属各一行，未归属没有用量时不列。 */
export function spendRows(report) {
  return [
    ...report.customers.map(row => ({ ...row, key: `customer:${row.id}` })),
    ...(report.unassigned.calls > 0 ? [{ ...report.unassigned, key: 'unassigned', id: '', name: '', current: null }] : []),
  ]
}

// 名称来自配置，开头是公式字符时加单引号，表格软件打开时不会当公式执行。
const cell = value => {
  const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}
/** 每个客户每个模型一行，给账单用；带 BOM，Excel 直接打开不乱码。 */
export function spendCsv(report, locale = 'zh-CN') {
  const t = text => translate(locale, text)
  const header = ['客户 ID', '客户', '开始日期', '结束日期', '服务', '模型', '花费', '币种', '调用', '输入', '输出', '缓存读取', '图片', '估算的调用', '没有价格的调用'].map(t)
  const lines = spendRows(report).flatMap(row => (row.models.length ? row.models : [{ ...row, service: '', model: '' }]).map(model => [
    row.id, row.key === 'unassigned' ? t('未归属') : row.name, report.range.from, report.range.to, model.service, model.model, model.cost, report.currency,
    model.calls, model.inputTokens, model.outputTokens, model.cacheReadTokens, model.images, model.estimatedCalls, model.unpricedCalls,
  ]))
  return `\uFEFF${[header, ...lines].map(line => line.map(cell).join(',')).join('\r\n')}\r\n`
}
