/**
 * S5 cross-site helpers: index-event fan-out (Events/Review "All my
 * sites") + per-site box health (/boxes). Pure merge/health fns are
 * exported for unit tests; fetchers use the shared session token via
 * transport (same pattern as vpsIndex.ts — password never stored).
 *
 * Index event row (smart-nvr index/app.py GET /events, SELECT *):
 *  { review_id, site_id, cam, start_ts (ISO string), end_ts, objects
 *    (JSON string), severity, thumb, clip_kind, s3_object, ... }
 * Box health row (GET /boxes, S5):
 *  { id, site_id, wg_ip, last_seen (epoch|null), version, cams_online,
 *    online (last_seen within 180s), last_seen_ago_s (int|null) }
 */
import { getMode, indexUrlFor, loadPersistedSession, siteBoxUrl } from './transport'

export interface IndexEvent {
  review_id: string
  site_id?: string
  cam: string
  start_ts: string | number
  end_ts?: string | number | null
  objects?: string | string[] | null
  severity?: string | null
  thumb?: string | null
  clip_kind?: string | null
  s3_object?: string | null
}

export interface BoxHealth {
  id: string
  site_id: string
  wg_ip?: string
  last_seen?: number | null
  version?: string | null
  cams_online?: number | null
  online?: boolean
  last_seen_ago_s?: number | null
}

export const ALL_SITES_CAP = 200

function sessionToken(): string {
  const m = getMode()
  if (m.kind === 'remote' && m.token) return m.token
  return loadPersistedSession()?.token ?? ''
}

async function authedIndexFetch(path: string, siteId?: string): Promise<Response> {
  const m = getMode()
  let url = indexUrlFor(m, path)
  if (siteId) url += `${url.includes('?') ? '&' : '?'}site_id=${encodeURIComponent(siteId)}`
  return fetch(url, { headers: { Authorization: `Bearer ${sessionToken()}` } })
}

// ---------- events ----------

/** Epoch seconds from an ISO string / epoch number / numeric string. NaN if unparsable. */
export function parseStartTs(v: string | number | null | undefined): number {
  if (v == null || v === '') return NaN
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN
  const asNum = Number(v)
  if (v.trim() !== '' && Number.isFinite(asNum) && !/[TtZz:\-/]/.test(v)) return asNum
  const t = Date.parse(v)
  return Number.isFinite(t) ? t / 1000 : NaN
}

/**
 * Merge per-site event lists: sort by start_ts desc, dedupe on
 * (site_id, review_id), cap (default 200). Unparsable timestamps sink
 * to the end. Pure — inputs are not mutated.
 */
export function mergeIndexEvents(perSite: IndexEvent[][], cap = ALL_SITES_CAP): IndexEvent[] {
  const seen = new Set<string>()
  const out: IndexEvent[] = []
  for (const list of perSite) {
    for (const ev of list) {
      const key = `${ev.site_id ?? ''}:${ev.review_id}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(ev)
    }
  }
  const ts = (ev: IndexEvent) => {
    const t = parseStartTs(ev.start_ts)
    return Number.isFinite(t) ? t : -Infinity
  }
  out.sort((a, b) => ts(b) - ts(a))
  return out.slice(0, cap)
}

/** Index `objects` is a JSON string (or already an array); tolerate both. */
export function eventObjects(ev: IndexEvent): string[] {
  if (Array.isArray(ev.objects)) return ev.objects
  if (typeof ev.objects === 'string') {
    try {
      const p = JSON.parse(ev.objects) as unknown
      if (Array.isArray(p)) return p.filter((x): x is string => typeof x === 'string')
      return p ? [String(p)] : []
    } catch { return ev.objects ? [ev.objects] : [] }
  }
  return []
}

/**
 * Thumbnail URL for an index event, pinned to the ITEM's site prefix
 * (not the current site context): the stored `thumb` path if present,
 * else the Frigate event thumbnail endpoint for that review id.
 */
export function thumbUrlForIndexEvent(ev: IndexEvent): string {
  const site = ev.site_id ?? ''
  if (ev.thumb) {
    // Stored thumbs may be box-relative clip paths (e.g. /media/frigate/…);
    // normalize like Review does, then prefix with the item site.
    const p = ev.thumb.replace(/^https?:\/\/[^/]+/, '').replace(/^\/media\/frigate/, '')
    if (p) return siteBoxUrl(site, p)
  }
  return siteBoxUrl(site, `api/events/${ev.review_id}/thumbnail.jpg`)
}

/** GET /events scoped to one site (index honors ?site_id= via require_scope). */
export async function fetchIndexEvents(siteId: string, opts: { cam?: string; from?: string; limit?: number } = {}): Promise<IndexEvent[]> {
  const params = new URLSearchParams()
  if (opts.cam) params.set('cam', opts.cam)
  if (opts.from) params.set('from', opts.from)
  if (opts.limit) params.set('limit', String(opts.limit))
  const qs = params.toString()
  const res = await authedIndexFetch(`/events${qs ? `?${qs}` : ''}`, siteId)
  if (!res.ok) throw new Error(`events fetch failed (${res.status})`)
  const d = (await res.json()) as { events?: IndexEvent[] }
  return (d.events ?? []).map((ev) => ({ ...ev, site_id: ev.site_id ?? siteId }))
}

/**
 * "All my sites": fan out per site (Archive pattern), merge-sort desc,
 * cap 200. Per-site failures are tolerated — failed site ids are
 * returned alongside whatever did load.
 */
export async function fetchAllSitesEvents(
  siteIds: string[],
  opts: { from?: string } = {},
): Promise<{ items: IndexEvent[]; failedSiteIds: string[] }> {
  const results = await Promise.all(siteIds.map(async (id) => {
    try { return { id, items: await fetchIndexEvents(id, opts), ok: true } }
    catch { return { id, items: [] as IndexEvent[], ok: false } }
  }))
  return {
    items: mergeIndexEvents(results.map((r) => r.items)),
    failedSiteIds: results.filter((r) => !r.ok).map((r) => r.id),
  }
}

// ---------- box health ----------

/** GET /boxes (session token). Unscoped, the index returns every site
 *  the user has a role on, each with online/last_seen_ago_s (S5). */
export async function fetchBoxes(): Promise<BoxHealth[]> {
  const res = await authedIndexFetch('/boxes')
  if (!res.ok) throw new Error(`boxes fetch failed (${res.status})`)
  const d = (await res.json()) as { boxes?: BoxHealth[] } | BoxHealth[]
  return (Array.isArray(d) ? d : d.boxes ?? []).filter(
    (b): b is BoxHealth => !!b && typeof (b as BoxHealth).site_id === 'string',
  )
}

export type HealthBucket = 'online' | 'warn' | 'offline' | 'never'

/** Age bucket for the health dot: <3min green, <15min amber, older red, never grey-red. */
export function healthBucket(agoS: number | null | undefined): HealthBucket {
  if (agoS == null || !Number.isFinite(agoS) || agoS < 0) return 'never'
  if (agoS < 180) return 'online'
  if (agoS < 900) return 'warn'
  return 'offline'
}

export function formatAgeAgo(agoS: number | null | undefined): string {
  if (agoS == null || !Number.isFinite(agoS) || agoS < 0) return 'never'
  if (agoS < 60) return 'just now'
  if (agoS < 3600) return `${Math.floor(agoS / 60)} min ago`
  if (agoS < 86400) return `${Math.floor(agoS / 3600)}h ago`
  return `${Math.floor(agoS / 86400)}d ago`
}

/**
 * Collapse boxes to the freshest row per site (usually exactly one box
 * per site; heartbeat-created `<site>-hb` rows shouldn't double a chip).
 * A never-seen box yields to any seen one for the same site.
 */
export function bestBoxPerSite(boxes: BoxHealth[]): Map<string, BoxHealth> {
  const out = new Map<string, BoxHealth>()
  for (const b of boxes) {
    const cur = out.get(b.site_id)
    if (!cur) { out.set(b.site_id, b); continue }
    const a = b.last_seen_ago_s
    const c = cur.last_seen_ago_s
    if (a != null && (c == null || a < c)) out.set(b.site_id, b)
  }
  return out
}
