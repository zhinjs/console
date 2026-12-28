import { translate } from '../i18n/locale.mjs'
import { serverCodeOf, statusFromError } from '../components/status-state-model.mjs'
export function readErrorSummary(error, resource, locale = 'zh-CN') {
 // The gateway answers for a stopped instance (ADR 0054 §3) and for a busy database: say which.
 const kind = statusFromError(error).kind
 if (kind === 'instance-unavailable') return translate(locale, "{0}由 Zhin 实例提供，实例现在没有响应。到「运维 → 实例」查看状态与日志，恢复后重试。", [resource])
 if (kind === 'database-busy') return translate(locale, "数据库正忙，暂时读不到{0}。请稍后重试。", [resource])
 return isReadDenied(error) ? translate(locale, "当前身份无权读取{0}。请使用具备相应权限的身份连接 Host。", [resource]) : translate(locale, "{0}读取失败。请检查错误详情后重试。", [resource])
}
/**
 * Whether a read failed because the identity lacks the permission. A failed request says so by its HTTP
 * status (`details.httpStatus`) or the Host's code; the denial texts are for failures kept as text only
 * and for Hosts that answer a refusal with another status. With a status known, 「403」 in the text is
 * just text (a file called `403.html`).
 */
export function isReadDenied(error) {
 const status = Number(error?.details?.httpStatus)
 const code = serverCodeOf(error)
 if (status === 403 || code === 'forbidden' || code === 'permission_denied') return true
 if (!(status > 0) && /\b403\b/.test(String(error ?? ''))) return true
 return /\bforbidden\b|scope does not allow|无权|权限不足|权限不允许|缺少\s*权限|missing permission/i.test(String(error ?? ''))
}
/**
 * The `StatusState` kind of a failed read. Reading again changes nothing on the Host, so 结果未知
 * (「不要直接重试」, for writes) is a plain failure; a 403 without a readable body (a proxy's page) is
 * still a refusal; a 401 is an ended session rather than a missing permission.
 */
export function readFailureKind(error) {
 const { kind } = statusFromError(error)
 if (kind === 'unknown') return isReadDenied(error) ? 'forbidden' : 'error'
 return kind === 'forbidden' && Number(error?.details?.httpStatus) === 401 ? 'error' : kind
}
export function shouldShowMissingEnv({ loaded, exists, dirty, readFailed }) {
 return loaded && exists === false && !dirty && !readFailed
}
