/** `next`, or `previous` when both maps hold the same entries (so readers of it are not re-rendered). */
export function keepEqualMap(previous, next) {
  if (!previous || previous.size !== next.size) return next
  for (const [key, value] of next) if (!previous.has(key) || !Object.is(previous.get(key), value)) return next
  return previous
}

/**
 * `next` with every field whose content did not change taken from `previous`. A polled record (plain
 * JSON) then keeps its nested objects, and whatever is derived from them, until they really change.
 */
export function keepEqualFields(previous, next) {
  if (!previous) return next
  const out = { ...next }
  for (const key of Object.keys(out)) {
    if (out[key] && typeof out[key] === 'object' && JSON.stringify(previous[key]) === JSON.stringify(out[key])) out[key] = previous[key]
  }
  return out
}

/** Same own fields with the same values, one level deep. */
export function sameFields(a, b) {
  if (Object.is(a, b)) return true
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && Object.is(a[key], b[key]))
}
