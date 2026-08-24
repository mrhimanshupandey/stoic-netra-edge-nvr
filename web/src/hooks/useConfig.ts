/** Cached /api/config with invalidation. */
import { useEffect, useState } from 'react'
import { frigate } from '../lib/frigate'

type Config = Record<string, unknown> & { cameras?: Record<string, Record<string, unknown>> }

let cache: Config | null = null
let pending: Promise<Config> | null = null
const subscribers = new Set<(c: Config | null) => void>()

async function fetchConfig(): Promise<Config> {
  if (cache) return cache
  if (!pending) {
    pending = frigate.config().then((c) => {
      cache = c as Config
      return cache
    }).finally(() => { pending = null })
  }
  return pending
}

export function useConfig(): { config: Config | null; loading: boolean; invalidate: () => void } {
  const [config, setLocal] = useState<Config | null>(cache)
  const [loading, setLoading] = useState(!cache)

  useEffect(() => {
    const sub = (c: Config | null) => { setLocal(c); setLoading(false) }
    subscribers.add(sub)
    if (!cache) fetchConfig().then(sub).catch(() => setLoading(false))
    else sub(cache)
    return () => { subscribers.delete(sub) }
  }, [])

  return { config, loading, invalidate: invalidateConfig }
}

export function invalidateConfig() {
  cache = null
  fetchConfig().then((c) => subscribers.forEach((s) => s(c))).catch(() => {})
}
