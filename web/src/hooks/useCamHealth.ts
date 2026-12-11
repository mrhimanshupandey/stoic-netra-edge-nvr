/** Per-camera health: polls /api/stats, exposes fps + online state. */
import { useEffect, useState } from 'react'
import { frigate } from '../lib/frigate'

export interface CamHealth {
  fps: number
  /** fps > 0 recently = streaming */
  online: boolean
  lastOnlineTs: number | null
}

const cache = new Map<string, CamHealth>()
const subs = new Set<() => void>()

function emit() { subs.forEach((fn) => fn()) }

/** Poll stats every 5s; mark a cam offline after 15s of zero fps. */
let poller: number | undefined
let pollers = 0

async function pollOnce() {
  try {
    const s = await frigate.stats() as {
      cameras?: Record<string, { camera_fps?: number }>
    }
    const now = Date.now()
    for (const [cam, v] of Object.entries(s.cameras ?? {})) {
      const fps = v.camera_fps ?? 0
      const prev = cache.get(cam)
      const lastOnlineTs =
        fps > 0 ? now : (prev?.lastOnlineTs ?? null)
      const online = fps > 0 || (lastOnlineTs !== null && now - lastOnlineTs < 15000)
      const next: CamHealth = { fps, online, lastOnlineTs }
      const old = cache.get(cam)
      if (!old || old.online !== online || Math.abs(old.fps - fps) > 0.3) {
        cache.set(cam, next)
        emit()
      } else {
        cache.set(cam, next)
      }
    }
  } catch {
    // backend unreachable → everything offline
    let changed = false
    for (const [cam, h] of cache) {
      if (h.online) { cache.set(cam, { ...h, online: false }); changed = true }
    }
    if (changed) emit()
  }
}

function subscribe(fn: () => void) {
  subs.add(fn)
  pollers++
  if (pollers === 1) {
    void pollOnce()
    poller = window.setInterval(() => { void pollOnce() }, 5000)
  }
  return () => {
    subs.delete(fn)
    pollers--
    if (pollers === 0 && poller) { window.clearInterval(poller); poller = undefined }
  }
}

/** Drop cached health (site switch — cam names may collide across sites). */
export function resetCamHealth() {
  cache.clear()
  emit()
}

export function useCamHealth(cam: string): CamHealth | null {
  const [, force] = useState(0)
  useEffect(() => subscribe(() => force((n) => n + 1)), [])
  return cache.get(cam) ?? null
}

export function useAllCamHealth(): Record<string, CamHealth> {
  const [, force] = useState(0)
  useEffect(() => subscribe(() => force((n) => n + 1)), [])
  return Object.fromEntries(cache)
}
