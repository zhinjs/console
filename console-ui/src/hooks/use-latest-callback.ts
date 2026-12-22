import { useCallback, useRef } from 'react'

/**
 * An event handler whose identity never changes and that always runs the latest `handler`, so a
 * memoized child (a message row, the member list) is not re-rendered because its parent was.
 * For events only: a function whose result is shown while rendering needs real dependencies.
 */
export function useLatestCallback<Args extends unknown[], Result>(handler: (...args: Args) => Result): (...args: Args) => Result {
  const latest = useRef(handler)
  latest.current = handler
  return useCallback((...args: Args) => latest.current(...args), [])
}
