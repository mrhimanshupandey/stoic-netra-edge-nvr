/** Events — searchable/filterable event list.
 *  S5: remote mode with >1 sites gains a scope toggle. "This site"
 *  (default) is the box feed via the gate, unchanged. "All my sites"
 *  fans out index /events?site_id=<each> (session token), merged by
 *  start_ts desc (cap 200) with a site badge+name per row; per-site
 *  failures are tolerated. Clicking a foreign-site row switches the
 *  site context (setSite) BEFORE opening detail — the siteEpoch remount
 *  in App re-renders EventDetail against the new site, and thumbnails
 *  in the merged list always use the ITEM's site prefix. */
import { useEffect, useMemo, useState } from 'react'
import { frigate, type FrigateEvent } from '../lib/frigate'
import { useConfig } from '../hooks/useConfig'
import { Chip, Spinner, EmptyState } from '../components/Glass'
import { boxUrl } from '../lib/transport'
import { useSession } from '../lib/session'
import { eventObjects, fetchAllSitesEvents, parseStartTs, thumbUrlForIndexEvent, type IndexEvent } from '../lib/crossSite'
import { ScopeToggle, type EventScope } from '../components/ScopeToggle'

function fmt(ts: number) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(ts * 1000))
}

export default function EventsFeed({ onOpen }: { onOpen: (id: string) => void }) {
  const { config } = useConfig()
  const { mode, sites, siteId, setSite } = useSession()
  const showToggle = mode === 'remote' && sites.length > 1
  const siteIdsKey = sites.map((s) => s.site_id).join(',')
  const [scope, setScope] = useState<EventScope>('site')

  // --- this-site (box/gate) feed, unchanged ---
  const boxCams = Object.keys(config?.cameras ?? {})
  const [items, setItems] = useState<FrigateEvent[]>([])
  const [status, setStatus] = useState<'loading' | 'idle' | 'error'>('loading')
  const [cam, setCam] = useState('all')

  useEffect(() => {
    if (scope !== 'site') return
    setStatus('loading')
    frigate.events({ cameras: cam !== 'all' ? cam : undefined, limit: 200 })
      .then((r) => { setItems(r); setStatus('idle') })
      .catch(() => setStatus('error'))
  }, [cam, scope])

  // --- all-sites (index fan-out) feed ---
  const [allItems, setAllItems] = useState<IndexEvent[]>([])
  const [allStatus, setAllStatus] = useState<'loading' | 'idle' | 'error'>('loading')
  const [failedSites, setFailedSites] = useState<string[]>([])

  useEffect(() => {
    if (scope !== 'all') return
    let alive = true
    setAllStatus('loading')
    fetchAllSitesEvents(siteIdsKey ? siteIdsKey.split(',') : [])
      .then(({ items: merged, failedSiteIds }) => {
        if (!alive) return
        setAllItems(merged); setFailedSites(failedSiteIds); setAllStatus('idle')
      })
      .catch(() => { if (alive) setAllStatus('error') })
    return () => { alive = false }
  }, [scope, siteIdsKey])

  const siteName = (id?: string) => sites.find((s) => s.site_id === id)?.name ?? id ?? ''
  const allCams = useMemo(() => [...new Set(allItems.map((e) => e.cam))], [allItems])
  const shownAll = useMemo(() => (cam === 'all' ? allItems : allItems.filter((e) => e.cam === cam)), [allItems, cam])
  const camChips = scope === 'all' ? allCams : boxCams

  function openAll(ev: IndexEvent) {
    // Switch context first so EventDetail (gate fetch + media URLs) targets
    // the item's site; siteEpoch remount keeps the modal open (Shell state).
    if (ev.site_id && ev.site_id !== siteId) setSite(ev.site_id)
    onOpen(ev.review_id)
  }

  const toggle = showToggle ? <ScopeToggle scope={scope} onChange={(s) => { setScope(s); setCam('all') }} /> : null

  if (scope === 'all' && showToggle) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-2.5">
        <div className="flex flex-wrap gap-1.5">
          {toggle}
          {camChips.map((c) => (
            <Chip key={c} active={cam === c} onClick={() => setCam(c)}>{c.replace(/_/g, ' ')}</Chip>
          ))}
          {cam !== 'all' && <Chip onClick={() => setCam('all')}>All cameras</Chip>}
          <span className="ink-faint self-center px-1 text-[11px]">{shownAll.length} events</span>
        </div>
        {failedSites.length > 0 && (
          <p className="ink-faint text-[11px]">Couldn't load {failedSites.map(siteName).join(', ')} — showing the rest.</p>
        )}
        {allStatus === 'loading' && <Spinner />}
        {allStatus === 'error' && <p className="py-8 text-center text-[13px] text-[var(--danger)]">Couldn't load events.</p>}
        {allStatus === 'idle' && shownAll.length === 0 && (
          <EmptyState title="No events yet" hint="Detections appear here once the engine spots objects." />
        )}
        {shownAll.length > 0 && (
          <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
            <ul className="divide-y divide-black/5">
              {shownAll.map((ev) => {
                const objs = eventObjects(ev)
                const t = parseStartTs(ev.start_ts)
                return (
                  <li key={`${ev.site_id ?? ''}:${ev.review_id}`}>
                    <button onClick={() => openAll(ev)} className="flex w-full items-center gap-3 px-1 py-2.5 text-left hover:bg-[var(--hover)]">
                      <img src={thumbUrlForIndexEvent(ev)} alt="" loading="lazy"
                        onError={(e) => { (e.target as HTMLImageElement).style.visibility = 'hidden' }}
                        className="h-12 w-20 rounded-md object-cover" />
                      <span className="w-24 shrink-0 text-[12px] font-semibold capitalize">{objs[0] ?? ev.severity ?? 'event'}</span>
                      <span className="ink-muted w-28 shrink-0 text-[12px] capitalize">{ev.cam.replace(/_/g, ' ')}</span>
                      <span className="glass-chip px-1.5 py-0.5 text-[10px]">{siteName(ev.site_id)}</span>
                      <span className="ink-faint flex-1 text-[12px]">{Number.isFinite(t) ? fmt(t) : ''}</span>
                      {ev.severity && <span className="glass-chip px-1.5 py-0.5 text-[10px] capitalize">{ev.severity.replace('_', ' ')}</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      <div className="flex flex-wrap gap-1.5">
        {toggle}
        <Chip active={cam === 'all'} onClick={() => setCam('all')}>All cameras</Chip>
        {boxCams.map((c) => (
          <Chip key={c} active={cam === c} onClick={() => setCam(c)}>{c.replace(/_/g, ' ')}</Chip>
        ))}
        <span className="ink-faint self-center px-1 text-[11px]">{items.length} events</span>
      </div>

      {status === 'loading' && <Spinner />}
      {status === 'error' && <p className="py-8 text-center text-[13px] text-[var(--danger)]">Couldn't load events.</p>}
      {status === 'idle' && items.length === 0 && (
        <EmptyState title="No events yet" hint="Detections appear here once the engine spots objects." />
      )}

      {items.length > 0 && (
        <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
          <ul className="divide-y divide-black/5">
            {items.map((ev) => (
              <li key={ev.id}>
                <button onClick={() => onOpen(ev.id)} className="flex w-full items-center gap-3 px-1 py-2.5 text-left hover:bg-[var(--hover)]">
                  <img src={boxUrl(`api/events/${ev.id}/thumbnail.jpg`)} alt="" loading="lazy"
                    onError={(e) => { (e.target as HTMLImageElement).style.visibility = 'hidden' }}
                    className="h-12 w-20 rounded-md object-cover" />
                  <span className="w-24 shrink-0 text-[12px] font-semibold capitalize">{ev.label}</span>
                  <span className="ink-muted w-28 shrink-0 text-[12px] capitalize">{ev.camera.replace(/_/g, ' ')}</span>
                  <span className="ink-faint flex-1 text-[12px]">{fmt(ev.start_time)}</span>
                  <span className="glass-chip px-1.5 py-0.5 text-[10px]">{Math.round((ev.top_score ?? 0) * 100)}%</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
