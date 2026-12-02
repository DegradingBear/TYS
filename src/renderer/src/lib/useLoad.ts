import { useCallback, useEffect, useState, type DependencyList } from 'react'

export interface Loaded<T> {
  data: T | undefined
  error: string | null
  /** True until the first load finishes. */
  loading: boolean
  reload: () => void
}

/** Runs an async loader when `deps` change and exposes the result plus a `reload`. */
export function useLoad<T>(load: () => Promise<T>, deps: DependencyList): Loaded<T> {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    let live = true
    load().then(
      (d) => {
        if (!live) return
        setData(d)
        setError(null)
      },
      (e: unknown) => {
        if (!live) return
        setError(e instanceof Error ? e.message : String(e))
      }
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce])

  const reload = useCallback(() => setNonce((n) => n + 1), [])
  // Previous data stays visible while a reload is in flight.
  return { data, error, loading: data === undefined && error === null, reload }
}
