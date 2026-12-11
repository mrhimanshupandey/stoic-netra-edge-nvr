/** S5 per-site health strip: one chip per site (remote mode), polled
 *  from index /boxes every 30s with the session token. Dot: green
 *  <3min, amber <15min, red older, grey-red never. Click → setSite.
 *  Rendered by AppShell only in remote mode (hidden locally). */
import { useEffect, useState } from 'react'
import { useSession } from '../../lib/session'
import { bestBoxPerSite, fetchBoxes, formatAgeAgo, healthBucket, type BoxHealth } from '../../lib/crossSite'

const DOT: Record<ReturnType<typeof healthBucket>, string> = {
  online: 'bg-[var(--success)]',
  warn: 'bg-amber-400',
  offline: 'bg-[var(--danger)]',
  never: 'bg-[var(--danger)] opacity-50',
}
const LABEL: Record<ReturnType<typeof healthBucket>, string> = {
  online: 'online', warn: 'stale', offline: 'offline', never: 'never seen',
}

export function SiteHealthStrip() {
  const { mode, sites, siteId, setSite } = useSession()
  const [boxes, setBoxes] = useState<BoxHealth[]>([])

  useEffect(() => {
    if (mode !== 'remote') return
    let alive = true
    const poll = async () => {
      try {
        const b = await fetchBoxes()
        if (alive) setBoxes(b) // keep last-known on failure
      } catch { /* keep last-known */ }
    }
    void poll()
    const t = setInterval(() => void poll(), 30_000)
    return () => { alive = false; clearInterval(t) }
  }, [mode])

  if (mode !== 'remote' || sites.length === 0) return null
  const bySite = bestBoxPerSite(boxes)

  return (
    <div className="mx-2.5 mt-2 flex shrink-0 gap-1.5 overflow-x-auto pb-0.5" aria-label="Site health">
      {sites.map((s) => {
        const box = bySite.get(s.site_id)
        const ago = box?.last_seen_ago_s ?? null
        const bucket = healthBucket(ago)
        const active = s.site_id === siteId
        return (
          <button key={s.site_id} onClick={() => setSite(s.site_id)}
            title={`${s.name} — ${LABEL[bucket]}${box?.version ? ` · v${box.version}` : ''}`}
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] transition-colors ${
              active ? 'bg-[var(--active)] font-semibold shadow-sm' : 'glass-chip hover:bg-[var(--hover)]'
            }`}>
            <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[bucket]}`} />
            <span className="max-w-36 truncate">{s.name}</span>
            <span className="ink-faint">{formatAgeAgo(ago)}</span>
            {box?.cams_online != null && (
              <span className="ink-faint" title="cameras online">· {box.cams_online} cam{box.cams_online === 1 ? '' : 's'}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
