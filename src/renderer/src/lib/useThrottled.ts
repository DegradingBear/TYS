import { useEffect, useRef, useState } from 'react'

/**
 * Returns `value`, but while `enabled` it changes at most once every `ms` (always ending
 * on the latest value). Used to avoid re-rendering expensive content on every streamed
 * token. When `enabled` is false the value passes straight through.
 */
export function useThrottled<T>(value: T, ms: number, enabled: boolean): T {
  const [shown, setShown] = useState(value)
  const lastFlush = useRef(0)

  useEffect(() => {
    if (!enabled) return
    const wait = Math.max(0, lastFlush.current + ms - Date.now())
    const timer = setTimeout(() => {
      lastFlush.current = Date.now()
      setShown(value)
    }, wait)
    return () => clearTimeout(timer)
  }, [value, ms, enabled])

  return enabled ? shown : value
}
